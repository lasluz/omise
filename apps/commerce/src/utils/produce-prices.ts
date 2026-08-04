import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { PRICE_HISTORY_MODULE } from "../modules/price-history"
import type { PriceHistoryModuleService } from "../modules/price-history/service"
import { resolveTierPriceLists, type TierPriceLists } from "./tier-price-lists"

/**
 * Data layer for Pablo's price screen: one row per variant with the three
 * CRC tier prices side by side. CRC-only BY CONSTRUCTION — other currencies
 * are never selected, so the screen cannot edit them. Scale note: loads the
 * full (small) catalog; revisit before thousands of variants.
 */

export const PRODUCE_CURRENCY = "crc"

export interface ProducePriceRow {
  variant_id: string
  product_id: string
  product_title: string
  variant_title: string
  sku: string | null
  household: number | null
  regular: number | null
  special: number | null
  last_change: { at: string; tier: string; by: string | null } | null
}

interface VariantRecord {
  id: string
  title: string
  sku: string | null
  product?: { id: string; title: string } | null
  price_set?: {
    id: string
    prices?: {
      id: string
      amount: number
      currency_code: string
      price_list_id: string | null
    }[]
  } | null
}

async function listVariantRecords(
  container: MedusaContainer,
  variantId?: string,
): Promise<VariantRecord[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "variant",
    fields: [
      "id",
      "title",
      "sku",
      "product.id",
      "product.title",
      "price_set.id",
      "price_set.prices.id",
      "price_set.prices.amount",
      "price_set.prices.currency_code",
      "price_set.prices.price_list_id",
    ],
    ...(variantId ? { filters: { id: variantId } } : {}),
  })
  return data as unknown as VariantRecord[]
}

/** price_set_id -> {price id, amount} for a tier list's CRC prices. */
async function listTierListPrices(
  container: MedusaContainer,
  priceListId: string,
): Promise<Map<string, { id: string; amount: number }>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "price_list",
    fields: ["id", "prices.id", "prices.amount", "prices.currency_code", "prices.price_set_id"],
    filters: { id: priceListId },
  })
  const map = new Map<string, { id: string; amount: number }>()
  const prices =
    (data[0] as unknown as {
      prices?: { id: string; amount: number; currency_code: string; price_set_id: string }[]
    } | undefined)?.prices ?? []
  for (const price of prices) {
    if (price.currency_code !== PRODUCE_CURRENCY) continue
    map.set(price.price_set_id, { id: price.id, amount: Number(price.amount) })
  }
  return map
}

export interface VariantPricingState {
  variant: VariantRecord
  price_set_id: string
  /** every base price on the variant (all currencies) — needed because
   * variant price updates use replace semantics */
  base_prices: { id: string; amount: number; currency_code: string }[]
  base_crc: { id: string; amount: number } | null
  tiers: TierPriceLists
  regular_price: { id: string; amount: number } | null
  special_price: { id: string; amount: number } | null
}

export async function getVariantPricingState(
  container: MedusaContainer,
  variantId: string,
): Promise<VariantPricingState | undefined> {
  const [records, tiers] = await Promise.all([
    listVariantRecords(container, variantId),
    resolveTierPriceLists(container),
  ])
  const variant = records[0]
  if (!variant?.price_set?.id) return undefined

  const basePrices = (variant.price_set.prices ?? [])
    .filter((p) => !p.price_list_id)
    .map((p) => ({ id: p.id, amount: Number(p.amount), currency_code: p.currency_code }))
  const baseCrc = basePrices.find((p) => p.currency_code === PRODUCE_CURRENCY) ?? null

  const regularMap = tiers.REGULAR
    ? await listTierListPrices(container, tiers.REGULAR.price_list_id)
    : new Map<string, { id: string; amount: number }>()
  const specialMap = tiers.SPECIAL
    ? await listTierListPrices(container, tiers.SPECIAL.price_list_id)
    : new Map<string, { id: string; amount: number }>()

  return {
    variant,
    price_set_id: variant.price_set.id,
    base_prices: basePrices,
    base_crc: baseCrc ? { id: baseCrc.id, amount: baseCrc.amount } : null,
    tiers,
    regular_price: regularMap.get(variant.price_set.id) ?? null,
    special_price: specialMap.get(variant.price_set.id) ?? null,
  }
}

export async function listProducePriceRows(
  container: MedusaContainer,
): Promise<ProducePriceRow[]> {
  const [records, tiers] = await Promise.all([
    listVariantRecords(container),
    resolveTierPriceLists(container),
  ])
  const regularMap = tiers.REGULAR
    ? await listTierListPrices(container, tiers.REGULAR.price_list_id)
    : new Map<string, { id: string; amount: number }>()
  const specialMap = tiers.SPECIAL
    ? await listTierListPrices(container, tiers.SPECIAL.price_list_id)
    : new Map<string, { id: string; amount: number }>()

  const priceHistory =
    container.resolve<PriceHistoryModuleService>(PRICE_HISTORY_MODULE)
  const changes = await priceHistory.listPriceChanges(
    { variant_id: records.map((v) => v.id) },
    { order: { created_at: "DESC" }, take: 1000 },
  )
  const lastByVariant = new Map<string, { at: string; tier: string; by: string | null }>()
  for (const change of changes) {
    if (!lastByVariant.has(change.variant_id)) {
      lastByVariant.set(change.variant_id, {
        at: String(change.created_at),
        tier: change.tier,
        by: change.changed_by ?? null,
      })
    }
  }

  const rows = records
    .filter((v) => v.price_set?.id)
    .map((v) => {
      const setId = v.price_set!.id
      const baseCrc = (v.price_set!.prices ?? []).find(
        (p) => !p.price_list_id && p.currency_code === PRODUCE_CURRENCY,
      )
      return {
        variant_id: v.id,
        product_id: v.product?.id ?? "",
        product_title: v.product?.title ?? "",
        variant_title: v.title,
        sku: v.sku,
        household: baseCrc ? Number(baseCrc.amount) : null,
        regular: regularMap.get(setId)?.amount ?? null,
        special: specialMap.get(setId)?.amount ?? null,
        last_change: lastByVariant.get(v.id) ?? null,
      }
    })
    .sort((a, b) =>
      (a.product_title + a.variant_title).localeCompare(
        b.product_title + b.variant_title,
        "es",
      ),
    )
  // Only CRC-priced presentations belong on Pablo's screen — demo/foreign
  // catalog rows without any colón price would render as empty noise.
  return rows.filter(
    (r) => r.household !== null || r.regular !== null || r.special !== null,
  )
}
