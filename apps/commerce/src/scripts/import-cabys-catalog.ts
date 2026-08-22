import type { ExecArgs } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  Modules,
  ProductStatus,
} from "@medusajs/framework/utils"
import {
  createProductCategoriesWorkflow,
  createProductsWorkflow,
} from "@medusajs/medusa/core-flows"

import sourceFile from "../../data/cabys-source.json"
import { PRODUCE_CATALOG_MODULE } from "../modules/produce-catalog"
import {
  CATEGORY_LABELS,
  UNIT_LABELS,
  buildCatalog,
  type CatalogEntry,
  type SourceRecord,
} from "../utils/cabys-catalog"
import { NO_CR_TAX_REGION, syncIvaBrackets } from "../utils/iva-brackets"

/**
 * Imports the client's real CABYS catalog.
 *
 *   npx medusa exec ./src/scripts/import-cabys-catalog.ts
 *
 * Idempotent: matched by CABYS code first, handle second, so running it twice
 * updates in place and never creates a second product.
 *
 * It also refuses to clobber the owner. Once Pablo has renamed a product, set
 * its price, confirmed its unit or marked it sold out, a re-import leaves
 * those alone and refreshes only what the spreadsheet owns — the official
 * name, the IVA bracket and the category. An import that overwrote a week of
 * the client's edits would be worse than one that never ran.
 *
 * Deliberately NOT written here: prices. Every product lands with no price at
 * all, because the price is the owner's to enter, and a product with no price
 * is invisible to the storefront by construction (it seeds as `draft`).
 */

type ImportReport = {
  fromSpreadsheet: number
  manualAdditions: number
  productsCreated: number
  productsUpdated: number
  classificationsCreated: number
  classificationsUpdated: number
  presentationsCreated: number
  withoutPrice: number
  withoutConfirmedUnit: number
  incomplete: number
  byBracket: { reduced: number; general: number; unclassified: number }
  byCategory: Record<string, number>
  warnings: string[]
}

/** One variant per product at seed time; more units are added by hand later. */
const skuFor = (entry: CatalogEntry) =>
  `${entry.handle.toUpperCase()}-${entry.unit_of_sale.toUpperCase()}`

export default async function importCabysCatalog({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const taxModule = container.resolve(Modules.TAX)
  const produceCatalog: any = container.resolve(PRODUCE_CATALOG_MODULE)

  // ---- 1. Build and validate before touching the database -------------------
  // buildCatalog throws with every offending row listed, not just the first.
  const catalog = buildCatalog(sourceFile.records as SourceRecord[])
  logger.info(`CABYS catalog validated: ${catalog.length} products.`)

  // ---- 2. Pre-flight: everything the catalog hangs off must already exist ----
  const [crTaxRegion] = await taxModule.listTaxRegions({ country_code: "cr" })
  if (!crTaxRegion) throw new Error(NO_CR_TAX_REGION)

  const { data: salesChannels } = await query.graph({
    entity: "sales_channel",
    fields: ["id", "name"],
  })
  const salesChannel = salesChannels[0]
  if (!salesChannel) throw new Error("No sales channel found — run the base seed first.")

  const { data: shippingProfiles } = await query.graph({
    entity: "shipping_profile",
    fields: ["id"],
  })
  const shippingProfile = shippingProfiles[0]
  if (!shippingProfile) throw new Error("No shipping profile found — run the base seed first.")

  // ---- 3. Categories --------------------------------------------------------
  const { data: existingCategories } = await query.graph({
    entity: "product_category",
    fields: ["id", "name"],
  })
  const categoryIdByName = new Map(
    (existingCategories as Array<{ id: string; name: string }>).map((c) => [c.name, c.id]),
  )

  const missingCategories = Object.values(CATEGORY_LABELS).filter(
    (name) => !categoryIdByName.has(name),
  )
  if (missingCategories.length > 0) {
    const { result: created } = await createProductCategoriesWorkflow(container).run({
      input: {
        product_categories: missingCategories.map((name) => ({ name, is_active: true })),
      },
    })
    for (const category of created) categoryIdByName.set(category.name, category.id)
    logger.info(`Created ${created.length} product categor(ies): ${missingCategories.join(", ")}.`)
  }

  // ---- 4. What is already in the database -----------------------------------
  const handles = catalog.map((entry) => entry.handle)
  const { data: existingProducts } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "handle",
      "title",
      "status",
      "variants.id",
      "variants.title",
      "variants.produce_presentation.id",
      "produce_classification.*",
    ],
    filters: { handle: handles },
  })

  type ExistingProduct = {
    id: string
    handle: string
    title: string
    status: string
    variants?: Array<{ id: string; title: string; produce_presentation?: unknown }>
    produce_classification?: Record<string, any> | Array<Record<string, any>>
  }

  const productByHandle = new Map(
    (existingProducts as ExistingProduct[]).map((product) => [product.handle, product]),
  )

  // A classification may already carry a CABYS code the accountant supplied
  // through the Admin for one of the two products the spreadsheet omits.
  const { data: allClassifications } = await query.graph({
    entity: "produce_classification",
    fields: ["id", "cabys_code", "product.id", "product.handle"],
  })
  const handleByCabysCode = new Map<string, string>()
  for (const row of allClassifications as Array<{
    cabys_code: string | null
    product?: { handle?: string } | Array<{ handle?: string }>
  }>) {
    const linked = Array.isArray(row.product) ? row.product : row.product ? [row.product] : []
    const handle = linked[0]?.handle
    if (row.cabys_code && handle) handleByCabysCode.set(row.cabys_code, handle)
  }

  const report: ImportReport = {
    fromSpreadsheet: catalog.filter((e) => e.source === "spreadsheet").length,
    manualAdditions: catalog.filter((e) => e.source === "manual").length,
    productsCreated: 0,
    productsUpdated: 0,
    classificationsCreated: 0,
    classificationsUpdated: 0,
    presentationsCreated: 0,
    withoutPrice: 0,
    withoutConfirmedUnit: 0,
    incomplete: 0,
    byBracket: { reduced: 0, general: 0, unclassified: 0 },
    byCategory: {},
    warnings: [],
  }

  // ---- 5. Create the products that do not exist yet --------------------------
  // Seeded as `draft` on purpose: no price has been entered, and Medusa's Store
  // API does not return drafts, so a priceless product cannot reach the public
  // catalog by accident. Publishing is the act of pricing it.
  const toCreate = catalog.filter((entry) => {
    const existingHandle =
      (entry.cabys_code && handleByCabysCode.get(entry.cabys_code)) || entry.handle
    return !productByHandle.has(existingHandle)
  })

  if (toCreate.length > 0) {
    const { result: created } = await createProductsWorkflow(container).run({
      input: {
        products: toCreate.map((entry) => ({
          title: entry.display_name,
          handle: entry.handle,
          status: ProductStatus.DRAFT,
          category_ids: [categoryIdByName.get(CATEGORY_LABELS[entry.category])!],
          shipping_profile_id: shippingProfile.id,
          sales_channels: [{ id: salesChannel.id }],
          options: [
            {
              title: "Presentación",
              values: [UNIT_LABELS[entry.unit_of_sale]],
            },
          ],
          variants: [
            {
              title: UNIT_LABELS[entry.unit_of_sale],
              sku: skuFor(entry),
              options: { ["Presentación"]: UNIT_LABELS[entry.unit_of_sale] },
              // ADR-0004: availability is a toggle, never a unit count.
              manage_inventory: false,
              // No `prices` key at all — the owner enters the price later.
            },
          ],
        })),
      },
    })

    report.productsCreated = created.length
    for (const product of created) {
      productByHandle.set(product.handle!, {
        id: product.id,
        handle: product.handle!,
        title: product.title,
        status: product.status,
        variants: (product.variants ?? []).map((v: any) => ({ id: v.id, title: v.title })),
      })
    }
  }

  // ---- 6. Classification and presentation, per product -----------------------
  // Decided in one pass, written in three batches. 178 products would otherwise
  // mean roughly 700 sequential round trips.
  const createdSet = new Set(toCreate)

  const classificationCreates: Array<{ productId: string; data: Record<string, unknown> }> = []
  const classificationUpdates: Array<Record<string, unknown>> = []
  const presentationCreates: Array<{ variantId: string; data: Record<string, unknown> }> = []

  for (const entry of catalog) {
    const existingHandle =
      (entry.cabys_code && handleByCabysCode.get(entry.cabys_code)) || entry.handle
    const product = productByHandle.get(existingHandle)
    if (!product) {
      report.warnings.push(`${entry.display_name}: product missing after create — skipped`)
      continue
    }
    if (!createdSet.has(entry)) report.productsUpdated += 1

    const linkedClassification = Array.isArray(product.produce_classification)
      ? product.produce_classification[0]
      : product.produce_classification
    const stored = linkedClassification?.id ? linkedClassification : null

    // The spreadsheet owns the official name, the bracket and the category.
    // Everything else belongs to the owner once they have touched it.
    const shared = {
      // Never blank out a code the accountant supplied through the Admin.
      cabys_code: entry.cabys_code ?? stored?.cabys_code ?? null,
      cabys_name: entry.cabys_name ?? stored?.cabys_name ?? null,
      tax_bracket: entry.tax_bracket ?? stored?.tax_bracket ?? null,
      category: entry.category,
      source: entry.source,
      source_row: entry.source_row,
      import_notes: entry.notes.length > 0 ? entry.notes : null,
    }
    const stillIncomplete = shared.cabys_code === null || shared.tax_bracket === null

    if (stored) {
      classificationUpdates.push({
        id: stored.id,
        ...shared,
        is_incomplete: stillIncomplete,
        // is_available, is_archived and needs_unit_review are the owner's.
      })
    } else {
      classificationCreates.push({
        productId: product.id,
        data: {
          ...shared,
          is_available: true,
          is_archived: false,
          is_incomplete: stillIncomplete,
          needs_unit_review: true,
        },
      })
    }

    // Presentation hangs off the variant (ADR-0009). Only attach one where we
    // can do it unambiguously: a single variant with no presentation yet. A
    // product that already sells in several units had those units chosen by a
    // human, and guessing which enum each maps to would be inventing data.
    const variants = product.variants ?? []
    if (variants.length === 1) {
      const variant = variants[0]!
      const hasPresentation = Array.isArray(variant.produce_presentation)
        ? variant.produce_presentation.length > 0
        : Boolean(variant.produce_presentation)
      if (!hasPresentation) {
        presentationCreates.push({
          variantId: variant.id,
          data: {
            unit_of_sale: entry.unit_of_sale,
            pack_size: entry.pack_size,
            pack_unit: entry.pack_unit,
          },
        })
      }
    } else if (variants.length > 1) {
      report.warnings.push(
        `${entry.display_name}: ${variants.length} existing variants — units left untouched`,
      )
    }
  }

  if (classificationUpdates.length > 0) {
    await produceCatalog.updateProduceClassifications(classificationUpdates)
    report.classificationsUpdated = classificationUpdates.length
  }

  if (classificationCreates.length > 0) {
    const created = await produceCatalog.createProduceClassifications(
      classificationCreates.map((item) => item.data),
    )
    // Bulk create returns rows in input order, which is what pairs each new
    // classification back to the product it was built for.
    await link.create(
      created.map((classification: { id: string }, index: number) => ({
        [Modules.PRODUCT]: { product_id: classificationCreates[index]!.productId },
        [PRODUCE_CATALOG_MODULE]: { produce_classification_id: classification.id },
      })),
    )
    report.classificationsCreated = created.length
  }

  if (presentationCreates.length > 0) {
    const created = await produceCatalog.createProducePresentations(
      presentationCreates.map((item) => item.data),
    )
    await link.create(
      created.map((presentation: { id: string }, index: number) => ({
        // `product_variant_id`, not `variant_id` — the link key follows the
        // model name, and the product link above uses `product_id`.
        [Modules.PRODUCT]: { product_variant_id: presentationCreates[index]!.variantId },
        [PRODUCE_CATALOG_MODULE]: { produce_presentation_id: presentation.id },
      })),
    )
    report.presentationsCreated = created.length
  }

  // ---- 7. Make the brackets real: native tax rates and rules (ADR-0012) ------
  const iva = await syncIvaBrackets(container)

  // ---- 8. Report -------------------------------------------------------------
  const { data: finalProducts } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "handle",
      "variants.id",
      "variants.prices.id",
      "produce_classification.tax_bracket",
      "produce_classification.category",
      "produce_classification.is_incomplete",
      "produce_classification.needs_unit_review",
    ],
    filters: { handle: handles },
  })

  for (const product of finalProducts as Array<any>) {
    const classification = Array.isArray(product.produce_classification)
      ? product.produce_classification[0]
      : product.produce_classification
    if (!classification) continue

    const hasPrice = (product.variants ?? []).some(
      (variant: any) => (variant?.prices ?? []).length > 0,
    )
    if (!hasPrice) report.withoutPrice += 1
    if (classification.needs_unit_review) report.withoutConfirmedUnit += 1
    if (classification.is_incomplete) report.incomplete += 1

    const bracket = (classification.tax_bracket ?? "unclassified") as keyof ImportReport["byBracket"]
    report.byBracket[bracket] += 1
    report.byCategory[classification.category] =
      (report.byCategory[classification.category] ?? 0) + 1
  }

  const line = (label: string, value: string | number) =>
    logger.info(`  ${label.padEnd(30)}${value}`)

  logger.info("")
  logger.info("Catálogo CABYS — importación")
  logger.info("──────────────────────────────────────────")
  line("Del archivo:", report.fromSpreadsheet)
  line("Añadidos a mano:", report.manualAdditions)
  line("Productos creados:", report.productsCreated)
  line("Productos actualizados:", report.productsUpdated)
  line("Clasificaciones creadas:", report.classificationsCreated)
  line("Clasificaciones actualizadas:", report.classificationsUpdated)
  line("Presentaciones creadas:", report.presentationsCreated)
  logger.info("")
  line("Sin precio:", report.withoutPrice)
  line("Sin unidad confirmada:", report.withoutConfirmedUnit)
  line("Incompletos (sin CABYS):", report.incomplete)
  logger.info("")
  line("IVA reducido (1%):", report.byBracket.reduced)
  line("IVA general (13%):", report.byBracket.general)
  line("Sin clasificar:", report.byBracket.unclassified)
  line("Reglas IVA aplicadas:", `+${iva.rulesAdded} / -${iva.rulesRemoved}`)
  logger.info("")
  line(
    "Por categoría:",
    Object.entries(report.byCategory)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([category, count]) => `${category} ${count}`)
      .join(" · "),
  )

  if (report.warnings.length > 0) {
    logger.info("")
    logger.warn(`Avisos (${report.warnings.length}):`)
    for (const warning of report.warnings) logger.warn(`  - ${warning}`)
  }

  logger.info("")
  logger.info(
    "Ningún precio fue escrito: el dueño los ingresa en el Admin. " +
      "Los productos nuevos quedan en `draft`, así que no aparecen en la tienda hasta tener precio.",
  )
}
