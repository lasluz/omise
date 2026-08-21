import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * Keeps Medusa's tax rates in step with the per-product IVA brackets stored on
 * `produce_classification`.
 *
 * ADR-0012 is explicit that VAT must be a per-product bracket expressed with
 * native tax rates and rules — no custom field decides what a cart is charged.
 * The classification table says *which* bracket a product is in; the tax rate
 * says *how much* that bracket costs. This function is the join between them,
 * and it is what makes the spreadsheet's 1% / 13% column actually reach a
 * customer's total instead of sitting in a decorative column.
 *
 * Shape (unchanged from the fixture it replaces):
 *   - REDUCED (1%) is the region default — anything unclassified inherits it.
 *   - GENERAL (13%) is an override carrying one rule per classified product.
 *
 * DEV VALUES. Neither rate is a fiscal statement; both still await the
 * accountant's answer on whether this taxpayer may apply the reduced rate at
 * all. See docs/adr/0012-iva-rate-is-a-development-fixture.md.
 */

export const REDUCED_RATE = 1
export const GENERAL_RATE = 13

export const REDUCED_CODE = "IVA-REDUCIDO-FIXTURE"
export const GENERAL_CODE = "IVA-GENERAL-FIXTURE"

/** The original flat-13%-on-everything fixture, replaced by the two brackets. */
const STALE_FLAT_CODE = "IVA-FIXTURE"

export const NO_CR_TAX_REGION =
  "No Costa Rica tax region found. Run `npx medusa exec ./src/scripts/seed-pablo-produce.ts` first — " +
  "without it there is no rate to attach brackets to and IVA renders as ₡0 (ADR-0012)."

export type IvaBracketSync = {
  reducedRateId: string
  generalRateId: string
  generalProductCount: number
  rulesAdded: number
  rulesRemoved: number
}

/** Product ids whose classification puts them in the general (13%) bracket. */
export async function listGeneralBracketProductIds(
  container: MedusaContainer,
): Promise<string[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "produce_classification",
    fields: ["id", "tax_bracket", "product.id"],
    filters: { tax_bracket: "general" },
  })

  const ids = new Set<string>()
  for (const row of data as Array<{ product?: { id?: string } | Array<{ id?: string }> }>) {
    // A 1:1 link reads back as an object, but the same field is an array when
    // the link is queried before Medusa knows the cardinality. Accept both.
    const linked = Array.isArray(row.product) ? row.product : row.product ? [row.product] : []
    for (const product of linked) if (product?.id) ids.add(product.id)
  }
  return [...ids]
}

export async function syncIvaBrackets(container: MedusaContainer): Promise<IvaBracketSync> {
  const taxModule = container.resolve(Modules.TAX)

  const [region] = await taxModule.listTaxRegions({ country_code: "cr" })
  if (!region) throw new Error(NO_CR_TAX_REGION)

  const rates = await taxModule.listTaxRates({ tax_region_id: region.id })
  const byCode = new Map(rates.map((rate) => [rate.code, rate]))

  const stale = byCode.get(STALE_FLAT_CODE)
  if (stale) await taxModule.deleteTaxRates([stale.id])

  const reduced =
    byCode.get(REDUCED_CODE) ??
    (await taxModule.createTaxRates({
      tax_region_id: region.id,
      name: `IVA reducido ${REDUCED_RATE}% (FIXTURE desarrollo — canasta básica, por confirmar con contador)`,
      code: REDUCED_CODE,
      rate: REDUCED_RATE,
      is_default: true,
    }))

  const general =
    byCode.get(GENERAL_CODE) ??
    (await taxModule.createTaxRates({
      tax_region_id: region.id,
      name: `IVA general ${GENERAL_RATE}% (FIXTURE desarrollo — por confirmar con contador)`,
      code: GENERAL_CODE,
      rate: GENERAL_RATE,
      is_default: false,
    }))

  // Reconcile the rules rather than recreating the rate: the rate id is what
  // an order's tax lines point at, and dropping it would orphan them.
  const desired = new Set(await listGeneralBracketProductIds(container))
  const existingRules = await taxModule.listTaxRateRules({ tax_rate_id: general.id })

  const current = new Map(
    existingRules
      .filter((rule) => rule.reference === "product")
      .map((rule) => [rule.reference_id, rule.id]),
  )

  const toAdd = [...desired].filter((productId) => !current.has(productId))
  const toRemove = [...current.entries()]
    .filter(([productId]) => !desired.has(productId))
    .map(([, ruleId]) => ruleId)

  if (toAdd.length > 0) {
    await taxModule.createTaxRateRules(
      toAdd.map((productId) => ({
        tax_rate_id: general.id,
        reference: "product",
        reference_id: productId,
      })),
    )
  }
  if (toRemove.length > 0) await taxModule.deleteTaxRateRules(toRemove)

  return {
    reducedRateId: reduced.id,
    generalRateId: general.id,
    generalProductCount: desired.size,
    rulesAdded: toAdd.length,
    rulesRemoved: toRemove.length,
  }
}
