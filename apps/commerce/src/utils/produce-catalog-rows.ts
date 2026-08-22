import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  CATEGORY_LABELS,
  UNIT_LABELS,
  type ProduceCategory,
  type TaxBracket,
  type UnitOfSale,
} from "./cabys-catalog"
import { GENERAL_RATE, REDUCED_RATE } from "./iva-brackets"
import { toCentimos } from "./money"
import { resolveTierPriceLists } from "./tier-price-lists"

/**
 * Data layer for the product management screen: one row per presentation
 * (variant), carrying everything the owner sees and edits in the table.
 *
 * Distinct from `produce-prices.ts`, which serves the Precios screen. That one
 * only lists presentations that already have a colón price, which is exactly
 * the 176 products this screen exists to fix — so it cannot be reused here.
 *
 * All three tier prices leave here as **integer céntimos**. Medusa's decimal
 * amount is converted at this boundary and nowhere else (see `money.ts`).
 *
 * Scale note: loads the whole catalog in a handful of queries. That is right
 * for 178 products and wrong for thousands — revisit with pagination then.
 */

export const PRODUCE_CURRENCY = "crc"

/**
 * The three prices every product carries, confirmed by the owner
 * (2026-08-22), cheapest last:
 *
 *   HOUSEHOLD — "casas". The most expensive, and **the only one the public
 *               storefront ever shows** (ADR-0010).
 *   REGULAR   — ordinary clients, whatever their volume. Intermediate.
 *   SPECIAL   — credit clients, the ones the owner keys in by hand today and
 *               who will get a customer code and 30-day terms later. Cheapest.
 *
 * Getting this order backwards publishes the wholesale price to the public,
 * so the mapping is stated here once and the labels come from it.
 */
export const PRICE_TIERS = ["HOUSEHOLD", "REGULAR", "SPECIAL"] as const
export type PriceTier = (typeof PRICE_TIERS)[number]

export const TIER_LABELS: Record<PriceTier, string> = {
  HOUSEHOLD: "Casas",
  REGULAR: "Clientes",
  SPECIAL: "Crédito",
}

/** Longer copy for tooltips and error messages. */
export const TIER_DESCRIPTIONS: Record<PriceTier, string> = {
  HOUSEHOLD: "El precio que ve el público en la tienda en línea.",
  REGULAR: "Clientes normales, compren mucho o poco.",
  SPECIAL: "Clientes con crédito y código de cliente, que pagan a fin de mes.",
}

export type TierPrices = Record<PriceTier, number | null>

/** Why a product cannot be published yet. Computed here so the table and the
 *  publish endpoint can never disagree about the rule. */
export type PublishBlocker = "sin_precio" | "sin_unidad" | "sin_cabys"

/** Spanish copy for each blocker, so the UI names what is missing by name. */
export const BLOCKER_LABELS: Record<PublishBlocker, string> = {
  sin_precio: "falta el precio de casas",
  sin_unidad: "falta la unidad de venta",
  sin_cabys: "falta el código CABYS",
}

export interface ProductAdminRow {
  product_id: string
  variant_id: string
  /** The short display name the owner recognises, e.g. "Tomate". */
  title: string
  handle: string
  variant_title: string
  sku: string | null
  category: ProduceCategory | null
  category_label: string
  unit_of_sale: UnitOfSale | null
  unit_label: string | null
  /** The unit was our proposal, not the owner's confirmation (ADR-0009). */
  needs_unit_review: boolean
  /** Integer céntimos per tier. null = never priced. */
  prices: TierPrices
  cabys_code: string | null
  cabys_name: string | null
  tax_bracket: TaxBracket | null
  /** Percent, read-only on this screen. A DEV FIXTURE (ADR-0012). */
  tax_rate: number
  is_available: boolean
  is_archived: boolean
  status: string
  /** Empty = publishable. */
  blockers: PublishBlocker[]
  /** Priced for casas but missing a wholesale tier. Not a publish blocker. */
  missing_tiers: PriceTier[]
}

export interface CatalogCounts {
  /** Presentations — the number of ROWS, which is what the table shows. */
  total: number
  /**
   * Distinct products behind those rows. Not the same number: Papa and Tomate
   * carry two presentations each (kilo and saco / kilo and bandeja), so the
   * header has to say both or it contradicts what the owner counts.
   */
  products: number
  published: number
  /** Cannot be published yet — the initial-load backlog. */
  incomplete: number
  without_price: number
  without_unit: number
  without_cabys: number
  /** Publishable, but a wholesale tier is still empty. */
  missing_tier_price: number
  archived: number
}

/**
 * A 1:1 module link reads back as an object, but the same field comes back as
 * an array before Medusa has resolved the cardinality. Both shapes are real —
 * `iva-brackets.ts` hits this too.
 */
function firstLinked<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

interface ProduceClassificationRecord {
  cabys_code: string | null
  cabys_name: string | null
  tax_bracket: TaxBracket | null
  category: ProduceCategory | null
  is_available: boolean
  is_archived: boolean
  needs_unit_review: boolean
}

interface ProductRecord {
  id: string
  title: string
  handle: string
  status: string
  variants?: Array<{
    id: string
    title: string
    sku: string | null
    price_set?: { id: string } | null
    prices?: Array<{ amount: number; currency_code: string; price_list_id: string | null }>
    produce_presentation?:
      | { unit_of_sale: UnitOfSale | null }
      | Array<{ unit_of_sale: UnitOfSale | null }>
      | null
  }>
  produce_classification?: ProduceClassificationRecord | ProduceClassificationRecord[] | null
}

/** The rate a bracket costs today. Unclassified inherits reduced (ADR-0012). */
export function rateForBracket(bracket: TaxBracket | null): number {
  return bracket === "general" ? GENERAL_RATE : REDUCED_RATE
}

/**
 * The publish rule, in one place.
 *
 * A product reaches the storefront only with the **casas** price, a unit of
 * sale and a CABYS code. Casas is the one the public is charged, so it is the
 * one that gates publication; an empty Clientes or Crédito price keeps a
 * product off nobody's screen and is reported separately.
 *
 * The CABYS code gates it too, because publishing without one puts a product
 * on sale under a tax bracket nobody chose (ADR-0012). Fresa and Culantro
 * castilla are exactly this case — the accountant still owes them a code.
 */
export function publishBlockers(row: {
  prices: TierPrices
  unit_of_sale: UnitOfSale | null
  cabys_code: string | null
}): PublishBlocker[] {
  const blockers: PublishBlocker[] = []
  if (row.prices.HOUSEHOLD === null) blockers.push("sin_precio")
  if (!row.unit_of_sale) blockers.push("sin_unidad")
  if (!row.cabys_code) blockers.push("sin_cabys")
  return blockers
}

/** price_set_id -> céntimos, for one tier's price list. */
async function listTierPrices(
  container: MedusaContainer,
  priceListId: string,
): Promise<Map<string, number>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "price_list",
    fields: ["id", "prices.amount", "prices.currency_code", "prices.price_set_id"],
    filters: { id: priceListId },
  })
  const prices =
    (
      data[0] as unknown as {
        prices?: { amount: number; currency_code: string; price_set_id: string }[]
      } | undefined
    )?.prices ?? []
  const map = new Map<string, number>()
  for (const price of prices) {
    if (price.currency_code !== PRODUCE_CURRENCY) continue
    map.set(price.price_set_id, toCentimos(Number(price.amount)))
  }
  return map
}

async function listProductRecords(
  container: MedusaContainer,
  productId?: string,
): Promise<ProductRecord[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "handle",
      "status",
      "variants.id",
      "variants.title",
      "variants.sku",
      "variants.price_set.id",
      "variants.prices.amount",
      "variants.prices.currency_code",
      "variants.prices.price_list_id",
      "variants.produce_presentation.unit_of_sale",
      "produce_classification.cabys_code",
      "produce_classification.cabys_name",
      "produce_classification.tax_bracket",
      "produce_classification.category",
      "produce_classification.is_available",
      "produce_classification.is_archived",
      "produce_classification.needs_unit_review",
    ],
    ...(productId ? { filters: { id: productId } } : {}),
  })
  return data as unknown as ProductRecord[]
}

function toRows(
  records: ProductRecord[],
  regularByPriceSet: Map<string, number>,
  specialByPriceSet: Map<string, number>,
): ProductAdminRow[] {
  const rows: ProductAdminRow[] = []

  for (const product of records) {
    const classification = firstLinked(product.produce_classification)
    // No classification means the product is not part of the client's produce
    // catalog — demo rows from the original seed. They are not this screen's
    // business, and editing them here would be editing something else's data.
    if (!classification) continue

    for (const variant of product.variants ?? []) {
      const presentation = firstLinked(variant.produce_presentation)
      const unit = presentation?.unit_of_sale ?? null

      // Casas is the variant's own base CRC price; the other two are
      // overrides that live in their tier's price list.
      const base = (variant.prices ?? []).find(
        (p) => !p.price_list_id && p.currency_code === PRODUCE_CURRENCY,
      )
      const priceSetId = variant.price_set?.id ?? null
      const prices: TierPrices = {
        HOUSEHOLD: base ? toCentimos(Number(base.amount)) : null,
        REGULAR: priceSetId ? (regularByPriceSet.get(priceSetId) ?? null) : null,
        SPECIAL: priceSetId ? (specialByPriceSet.get(priceSetId) ?? null) : null,
      }

      const category = classification.category ?? null
      const blockers = publishBlockers({
        prices,
        unit_of_sale: unit,
        cabys_code: classification.cabys_code ?? null,
      })

      rows.push({
        product_id: product.id,
        variant_id: variant.id,
        title: product.title,
        handle: product.handle,
        variant_title: variant.title,
        sku: variant.sku ?? null,
        category,
        category_label: category ? CATEGORY_LABELS[category] : "—",
        unit_of_sale: unit,
        unit_label: unit ? UNIT_LABELS[unit] : null,
        needs_unit_review: classification.needs_unit_review ?? false,
        prices,
        cabys_code: classification.cabys_code ?? null,
        cabys_name: classification.cabys_name ?? null,
        tax_bracket: classification.tax_bracket ?? null,
        tax_rate: rateForBracket(classification.tax_bracket ?? null),
        is_available: classification.is_available,
        is_archived: classification.is_archived,
        status: product.status,
        blockers,
        missing_tiers: (["REGULAR", "SPECIAL"] as const).filter(
          (tier) => prices[tier] === null,
        ),
      })
    }
  }

  return rows.sort((a, b) =>
    `${a.title}${a.variant_title}`.localeCompare(`${b.title}${b.variant_title}`, "es"),
  )
}

export function countCatalog(rows: ProductAdminRow[]): CatalogCounts {
  const live = rows.filter((r) => !r.is_archived)
  return {
    total: live.length,
    products: new Set(live.map((r) => r.product_id)).size,
    published: live.filter((r) => r.status === "published").length,
    incomplete: live.filter((r) => r.blockers.length > 0).length,
    without_price: live.filter((r) => r.prices.HOUSEHOLD === null).length,
    without_unit: live.filter((r) => !r.unit_of_sale).length,
    without_cabys: live.filter((r) => !r.cabys_code).length,
    missing_tier_price: live.filter(
      (r) => r.blockers.length === 0 && r.missing_tiers.length > 0,
    ).length,
    archived: rows.filter((r) => r.is_archived).length,
  }
}

async function loadTierMaps(container: MedusaContainer) {
  const tiers = await resolveTierPriceLists(container)
  const [regular, special] = await Promise.all([
    tiers.REGULAR
      ? listTierPrices(container, tiers.REGULAR.price_list_id)
      : Promise.resolve(new Map<string, number>()),
    tiers.SPECIAL
      ? listTierPrices(container, tiers.SPECIAL.price_list_id)
      : Promise.resolve(new Map<string, number>()),
  ])
  return { tiers, regular, special }
}

export async function listProductAdminRows(
  container: MedusaContainer,
): Promise<ProductAdminRow[]> {
  const [records, maps] = await Promise.all([
    listProductRecords(container),
    loadTierMaps(container),
  ])
  return toRows(records, maps.regular, maps.special)
}

/** Rows for one product — what an action endpoint returns so the table can
 *  replace exactly what changed instead of refetching 178 rows. */
export async function getProductAdminRows(
  container: MedusaContainer,
  productId: string,
): Promise<ProductAdminRow[]> {
  const [records, maps] = await Promise.all([
    listProductRecords(container, productId),
    loadTierMaps(container),
  ])
  return toRows(records, maps.regular, maps.special)
}
