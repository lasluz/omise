import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  createPriceListPricesWorkflow,
  updatePriceListPricesWorkflow,
  updateProductVariantsWorkflow,
} from "@medusajs/medusa/core-flows"

import { PRODUCE_CATALOG_MODULE } from "../modules/produce-catalog"
import type { ProduceCatalogModuleService } from "../modules/produce-catalog/service"
import type { UnitOfSale } from "../utils/cabys-catalog"

/**
 * One save for a whole screenful of edits.
 *
 * The owner fills in price and unit of sale across many rows and presses
 * Guardar once, so this has to be atomic across BOTH stores it touches: the
 * variant's base price (core pricing) and the unit of sale (our
 * produce-catalog module). A half-applied batch would leave the owner
 * re-reading 176 rows to work out which ones took.
 *
 * Casas prices ride `updateProductVariantsWorkflow` and the two wholesale
 * tiers ride the price-list workflows, all of which bring their own
 * compensation. Units ride a custom step that captures the previous value per
 * variant and restores it on failure — including deleting a presentation row
 * it had to create.
 *
 * Everything here is built by the ROUTE from server-side state. The browser
 * sends variant ids and amounts, never price ids, price-set ids or currencies.
 */

export interface UnitAssignment {
  variant_id: string
  unit_of_sale: UnitOfSale
}

interface PresentationSnapshot {
  /**
   * Existing presentations restored on rollback. `unit_of_sale` is
   * non-nullable in the model, so a row that exists always has one to put
   * back — a null here would mean the column changed and the rollback is no
   * longer safe, which is why it is filtered out rather than coerced.
   */
  updated: { id: string; unit_of_sale: UnitOfSale }[]
  /** Presentation rows this step created, deleted on rollback. */
  created: { id: string; variant_id: string }[]
}

const setUnitsOfSaleStep = createStep(
  "set-produce-units-of-sale",
  async (assignments: UnitAssignment[], { container }) => {
    if (assignments.length === 0) {
      return new StepResponse<PresentationSnapshot>({ updated: [], created: [] })
    }

    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const produceCatalog =
      container.resolve<ProduceCatalogModuleService>(PRODUCE_CATALOG_MODULE)
    const link = container.resolve(ContainerRegistrationKeys.LINK)

    const variantIds = assignments.map((a) => a.variant_id)
    const { data } = await query.graph({
      entity: "variant",
      fields: ["id", "produce_presentation.id", "produce_presentation.unit_of_sale"],
      filters: { id: variantIds },
    })

    const existingByVariant = new Map<string, { id: string; unit_of_sale: UnitOfSale | null }>()
    for (const record of data as Array<{
      id: string
      produce_presentation?:
        | { id: string; unit_of_sale: UnitOfSale | null }
        | Array<{ id: string; unit_of_sale: UnitOfSale | null }>
        | null
    }>) {
      const presentation = Array.isArray(record.produce_presentation)
        ? record.produce_presentation[0]
        : record.produce_presentation
      if (presentation?.id) existingByVariant.set(record.id, presentation)
    }

    const snapshot: PresentationSnapshot = { updated: [], created: [] }

    const updates: Array<{ id: string; unit_of_sale: UnitOfSale }> = []
    const creates: UnitAssignment[] = []
    for (const assignment of assignments) {
      const existing = existingByVariant.get(assignment.variant_id)
      if (existing) {
        // Only record a rollback entry for a value that actually moves.
        if (existing.unit_of_sale !== assignment.unit_of_sale) {
          if (existing.unit_of_sale) {
            snapshot.updated.push({ id: existing.id, unit_of_sale: existing.unit_of_sale })
          }
          updates.push({ id: existing.id, unit_of_sale: assignment.unit_of_sale })
        }
      } else {
        creates.push(assignment)
      }
    }

    if (updates.length > 0) {
      await produceCatalog.updateProducePresentations(updates)
    }

    if (creates.length > 0) {
      // A variant added by hand after the import has no presentation row yet.
      // `needs_unit_review` does not apply: the owner is choosing the unit
      // right now, which is exactly the confirmation the flag waits for.
      const created = await produceCatalog.createProducePresentations(
        creates.map((c) => ({ unit_of_sale: c.unit_of_sale })),
      )
      await link.create(
        created.map((presentation: { id: string }, index: number) => ({
          [Modules.PRODUCT]: { product_variant_id: creates[index]!.variant_id },
          [PRODUCE_CATALOG_MODULE]: { produce_presentation_id: presentation.id },
        })),
      )
      snapshot.created = created.map((presentation: { id: string }, index: number) => ({
        id: presentation.id,
        variant_id: creates[index]!.variant_id,
      }))
    }

    return new StepResponse(snapshot, snapshot)
  },
  async (snapshot: PresentationSnapshot | undefined, { container }) => {
    if (!snapshot) return
    const produceCatalog =
      container.resolve<ProduceCatalogModuleService>(PRODUCE_CATALOG_MODULE)
    const link = container.resolve(ContainerRegistrationKeys.LINK)

    if (snapshot.updated.length > 0) {
      await produceCatalog.updateProducePresentations(snapshot.updated)
    }
    if (snapshot.created.length > 0) {
      await link.dismiss(
        snapshot.created.map((presentation) => ({
          [Modules.PRODUCT]: { product_variant_id: presentation.variant_id },
          [PRODUCE_CATALOG_MODULE]: { produce_presentation_id: presentation.id },
        })),
      )
      await produceCatalog.deleteProducePresentations(
        snapshot.created.map((presentation) => presentation.id),
      )
    }
  },
)

export interface SaveProduceCatalogBatchInput {
  /**
   * Casas (HOUSEHOLD) prices: the full base price array per variant with the
   * CRC amount already replaced. Variant price updates have REPLACE
   * semantics, so every currency the variant carries has to be passed back
   * or it is dropped.
   */
  variant_prices: {
    id: string
    prices: { id?: string; amount: number; currency_code: string }[]
  }[]
  /** Clientes / Crédito prices that already exist. `id` = the price list id. */
  list_updates: {
    id: string
    prices: { id: string; amount: number; currency_code: string; variant_id: string }[]
  }[]
  /** Clientes / Crédito prices being set for the first time. */
  list_creates: {
    id: string
    prices: { amount: number; currency_code: string; variant_id: string }[]
  }[]
  units: UnitAssignment[]
}

/**
 * Every step is guarded by `when`, because a realistic save touches only one
 * kind of edit — the owner fixes a column of Casas prices, or confirms a
 * column of units — and handing a core workflow an empty array is not
 * reliably a no-op.
 */
export const saveProduceCatalogBatchWorkflow = createWorkflow(
  "save-produce-catalog-batch",
  (input: SaveProduceCatalogBatchInput) => {
    when(input, (data) => data.units.length > 0).then(() => {
      setUnitsOfSaleStep(input.units)
    })
    when(input, (data) => data.variant_prices.length > 0).then(() => {
      updateProductVariantsWorkflow.runAsStep({
        input: { product_variants: input.variant_prices },
      })
    })
    when(input, (data) => data.list_updates.length > 0).then(() => {
      updatePriceListPricesWorkflow.runAsStep({ input: { data: input.list_updates } })
    })
    when(input, (data) => data.list_creates.length > 0).then(() => {
      createPriceListPricesWorkflow.runAsStep({ input: { data: input.list_creates } })
    })
    return new WorkflowResponse(true)
  },
)
