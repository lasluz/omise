import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { PRICE_HISTORY_MODULE } from "../modules/price-history"
import type { PriceHistoryModuleService } from "../modules/price-history/service"

/**
 * Price-audit capture: snapshot variant price rows before an admin write,
 * re-snapshot after it, diff by price id, and append PriceChange rows. Runs
 * at the admin-API boundary so edits made through the NATIVE Medusa Admin
 * are audited too — no custom screen required for the trail to exist.
 *
 * Scale note: snapshots load all variants' prices (optionally scoped to one
 * product). Fine at Pablo's catalog size; revisit before catalogs grow to
 * thousands of variants.
 */

/**
 * Captures run through a single serial queue: concurrent snapshot/diff work
 * on the global container produced "Transaction query already complete"
 * failures (= silently dropped audit rows) when two admin price edits landed
 * back-to-back. Serialization trades a little latency for a lossless trail.
 */
let captureQueue: Promise<unknown> = Promise.resolve()

export function enqueueCapture<T>(work: () => Promise<T>): Promise<T> {
  const next = captureQueue.then(
    () => withTransientRetry(work),
    () => withTransientRetry(work),
  )
  captureQueue = next.catch(() => undefined)
  return next
}

/**
 * Capture work shares the global container with order subscribers; when a
 * subscriber's transaction overlaps, knex throws "Transaction query already
 * complete". That's transient — retry briefly instead of dropping the row.
 */
async function withTransientRetry<T>(work: () => Promise<T>): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await work()
    } catch (e) {
      lastError = e
      if (!/Transaction query already complete/i.test((e as Error).message ?? "")) {
        throw e
      }
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)))
    }
  }
  throw lastError
}

export interface PriceRow {
  price_id: string
  variant_id: string
  variant_sku: string | null
  currency_code: string
  amount: number
  price_list_id: string | null
}

export type PriceSnapshot = Map<string, PriceRow>

export async function snapshotPrices(
  container: MedusaContainer,
  scope: { productId?: string; priceListId?: string } = {},
): Promise<PriceSnapshot> {
  // Two paths on purpose: the variant->price_set.prices relation returns
  // ONLY base prices (price-list prices are excluded from that view), so
  // price-list snapshots must read from the price_list side and map back to
  // variants via price_set_id.
  return scope.priceListId
    ? snapshotPriceListPrices(container, scope.priceListId)
    : snapshotBasePrices(container, scope.productId)
}

async function variantByPriceSet(
  container: MedusaContainer,
): Promise<Map<string, { variant_id: string; sku: string | null }>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: variants } = await query.graph({
    entity: "variant",
    fields: ["id", "sku", "price_set.id"],
  })
  const map = new Map<string, { variant_id: string; sku: string | null }>()
  for (const v of variants as {
    id: string
    sku: string | null
    price_set?: { id: string } | null
  }[]) {
    if (v.price_set?.id) map.set(v.price_set.id, { variant_id: v.id, sku: v.sku })
  }
  return map
}

async function snapshotPriceListPrices(
  container: MedusaContainer,
  priceListId: string,
): Promise<PriceSnapshot> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const snapshot: PriceSnapshot = new Map()
  const { data } = await query.graph({
    entity: "price_list",
    fields: ["id", "prices.id", "prices.amount", "prices.currency_code", "prices.price_set_id"],
    filters: { id: priceListId },
  })
  const priceList = data[0] as unknown as
    | {
        prices?: {
          id: string
          amount: number
          currency_code: string
          price_set_id: string
        }[]
      }
    | undefined
  if (!priceList?.prices?.length) return snapshot

  const bySet = await variantByPriceSet(container)
  for (const price of priceList.prices) {
    if (!price?.id) continue
    const variant = bySet.get(price.price_set_id)
    snapshot.set(price.id, {
      price_id: price.id,
      variant_id: variant?.variant_id ?? "unknown",
      variant_sku: variant?.sku ?? null,
      currency_code: price.currency_code,
      amount: Number(price.amount),
      price_list_id: priceListId,
    })
  }
  return snapshot
}

async function snapshotBasePrices(
  container: MedusaContainer,
  productId?: string,
): Promise<PriceSnapshot> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: variants } = await query.graph({
    entity: "variant",
    fields: [
      "id",
      "sku",
      "price_set.prices.id",
      "price_set.prices.amount",
      "price_set.prices.currency_code",
      "price_set.prices.price_list_id",
    ],
    ...(productId ? { filters: { product_id: productId } } : {}),
  })

  const snapshot: PriceSnapshot = new Map()
  for (const variant of variants as {
    id: string
    sku: string | null
    price_set?: {
      prices?: {
        id: string
        amount: number
        currency_code: string
        price_list_id: string | null
      }[]
    } | null
  }[]) {
    for (const price of variant.price_set?.prices ?? []) {
      if (!price?.id) continue
      snapshot.set(price.id, {
        price_id: price.id,
        variant_id: variant.id,
        variant_sku: variant.sku,
        currency_code: price.currency_code,
        amount: Number(price.amount),
        price_list_id: price.price_list_id ?? null,
      })
    }
  }
  return snapshot
}

/** price_list_id -> tier, via the list's customer-group rule + group metadata. */
async function resolveTier(
  container: MedusaContainer,
  priceListId: string | null,
  cache: Map<string, string>,
): Promise<string> {
  if (!priceListId) return "HOUSEHOLD"
  const cached = cache.get(priceListId)
  if (cached) return cached

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  let tier = "UNKNOWN"
  try {
    const { data } = await query.graph({
      entity: "price_list",
      fields: ["id", "price_list_rules.attribute", "price_list_rules.value"],
      filters: { id: priceListId },
    })
    const priceList = data[0] as unknown as
      | { price_list_rules?: { attribute: string; value: unknown }[] }
      | undefined
    const rule = (priceList?.price_list_rules ?? []).find(
      (r) => r.attribute === "customer.groups.id",
    )
    const groupIds: string[] = Array.isArray(rule?.value) ? rule.value : [rule?.value]
    if (groupIds[0]) {
      const { data: groups } = await query.graph({
        entity: "customer_group",
        fields: ["id", "metadata"],
        filters: { id: groupIds.filter(Boolean) },
      })
      const withTier = groups.find(
        (g) => typeof g?.metadata?.price_tier === "string",
      )
      if (withTier) tier = withTier.metadata!.price_tier as string
    }
  } catch {
    // attribution is best-effort; the amount change is still recorded
  }
  cache.set(priceListId, tier)
  return tier
}

export async function diffAndRecord(
  container: MedusaContainer,
  before: PriceSnapshot,
  after: PriceSnapshot,
  meta: { changedBy: string | null; source: string },
): Promise<number> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const rows: {
    variant_id: string
    variant_sku: string | null
    tier: string
    price_list_id: string | null
    currency_code: string
    previous_amount: number | null
    new_amount: number | null
    changed_by: string | null
    source: string
  }[] = []
  const tierCache = new Map<string, string>()

  const record = async (
    row: PriceRow,
    previous: number | null,
    next: number | null,
  ) => {
    rows.push({
      variant_id: row.variant_id,
      variant_sku: row.variant_sku,
      tier: await resolveTier(container, row.price_list_id, tierCache),
      price_list_id: row.price_list_id,
      currency_code: row.currency_code,
      previous_amount: previous,
      new_amount: next,
      changed_by: meta.changedBy,
      source: meta.source,
    })
  }

  for (const [priceId, prev] of before) {
    const next = after.get(priceId)
    if (!next) {
      await record(prev, prev.amount, null) // deleted
    } else if (next.amount !== prev.amount) {
      await record(next, prev.amount, next.amount) // updated
    }
  }
  for (const [priceId, next] of after) {
    if (!before.has(priceId)) await record(next, null, next.amount) // created
  }

  if (rows.length > 0) {
    const priceHistory =
      container.resolve<PriceHistoryModuleService>(PRICE_HISTORY_MODULE)
    await priceHistory.createPriceChanges(rows)
    logger.info(
      `price-audit: recorded ${rows.length} price change(s) ` +
        `(by ${meta.changedBy ?? "unknown"}, via ${meta.source})`,
    )
  }
  return rows.length
}
