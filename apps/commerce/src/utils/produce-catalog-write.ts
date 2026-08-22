import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import type { UnitOfSale } from "./cabys-catalog"
import { toCentimos, toMedusaAmount } from "./money"
import { PRICE_TIERS, PRODUCE_CURRENCY, type PriceTier } from "./produce-catalog-rows"
import { resolveTierPriceLists } from "./tier-price-lists"
import type { SaveProduceCatalogBatchInput } from "../workflows/save-produce-catalog-batch"

/**
 * Turns "what the owner edited" into "what the database must do", entirely
 * server-side.
 *
 * The browser sends variant ids, céntimo amounts and units — nothing else.
 * Price ids, price-set ids, price-list ids and the currency are all resolved
 * here, so a manipulated request cannot reach another tier, another currency
 * or another customer group. Same discipline as the Precios route, applied to
 * a whole screenful at once instead of one row.
 *
 * Everything is loaded in a fixed number of queries regardless of how many
 * rows were edited: the owner filling all 176 prices and pressing Guardar once
 * must not become 176 round trips.
 */

export interface RowChange {
  variant_id: string
  /** Integer céntimos per tier. A tier that is absent was not edited. */
  prices?: Partial<Record<PriceTier, number>>
  unit_of_sale?: UnitOfSale
}

/** One price that actually moves — what gets written to the audit trail. */
export interface PriceDiff {
  variant_id: string
  variant_sku: string | null
  tier: PriceTier
  price_list_id: string | null
  /** Céntimos, for the audit row. */
  previous_centimos: number | null
  next_centimos: number
}

export interface BatchPlan {
  input: SaveProduceCatalogBatchInput
  diffs: PriceDiff[]
  /** Rows that cannot be written, with a message naming the row. */
  rejected: { variant_id: string; message: string }[]
  /** Product ids touched, so the response can return exactly those rows. */
  product_ids: string[]
}

interface VariantState {
  id: string
  sku: string | null
  product_id: string
  price_set_id: string | null
  /** Every base price, all currencies — replace semantics need them all. */
  base_prices: { id: string; amount: number; currency_code: string }[]
}

async function loadVariantStates(
  container: MedusaContainer,
  variantIds: string[],
): Promise<Map<string, VariantState>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "variant",
    fields: [
      "id",
      "sku",
      "product.id",
      "price_set.id",
      "price_set.prices.id",
      "price_set.prices.amount",
      "price_set.prices.currency_code",
      "price_set.prices.price_list_id",
    ],
    filters: { id: variantIds },
  })

  const states = new Map<string, VariantState>()
  for (const record of data as unknown as Array<{
    id: string
    sku: string | null
    product?: { id: string } | null
    price_set?: {
      id: string
      prices?: {
        id: string
        amount: number
        currency_code: string
        price_list_id: string | null
      }[]
    } | null
  }>) {
    states.set(record.id, {
      id: record.id,
      sku: record.sku ?? null,
      product_id: record.product?.id ?? "",
      price_set_id: record.price_set?.id ?? null,
      base_prices: (record.price_set?.prices ?? [])
        .filter((price) => !price.price_list_id)
        .map((price) => ({
          id: price.id,
          amount: Number(price.amount),
          currency_code: price.currency_code,
        })),
    })
  }
  return states
}

/** price_set_id -> the existing price row in one tier's list. */
async function loadTierPrices(
  container: MedusaContainer,
  priceListId: string,
): Promise<Map<string, { id: string; amount: number }>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "price_list",
    fields: ["id", "prices.id", "prices.amount", "prices.currency_code", "prices.price_set_id"],
    filters: { id: priceListId },
  })
  const prices =
    (
      data[0] as unknown as {
        prices?: {
          id: string
          amount: number
          currency_code: string
          price_set_id: string
        }[]
      } | undefined
    )?.prices ?? []
  const map = new Map<string, { id: string; amount: number }>()
  for (const price of prices) {
    if (price.currency_code !== PRODUCE_CURRENCY) continue
    map.set(price.price_set_id, { id: price.id, amount: Number(price.amount) })
  }
  return map
}

export const NO_TIER_LISTS =
  "Falta el price list de un nivel de precio (Clientes o Crédito). " +
  "Ejecute el seed o revise Price Lists en el Admin."

export async function buildBatchPlan(
  container: MedusaContainer,
  changes: RowChange[],
): Promise<BatchPlan> {
  const variantIds = [...new Set(changes.map((change) => change.variant_id))]
  const [states, tiers] = await Promise.all([
    loadVariantStates(container, variantIds),
    resolveTierPriceLists(container),
  ])

  const wantsTierPrice = changes.some((change) =>
    (["REGULAR", "SPECIAL"] as const).some((tier) => change.prices?.[tier] !== undefined),
  )
  if (wantsTierPrice && (!tiers.REGULAR || !tiers.SPECIAL)) {
    throw new Error(NO_TIER_LISTS)
  }

  const [regularPrices, specialPrices] = await Promise.all([
    tiers.REGULAR
      ? loadTierPrices(container, tiers.REGULAR.price_list_id)
      : Promise.resolve(new Map<string, { id: string; amount: number }>()),
    tiers.SPECIAL
      ? loadTierPrices(container, tiers.SPECIAL.price_list_id)
      : Promise.resolve(new Map<string, { id: string; amount: number }>()),
  ])
  const existingByTier: Record<
    Exclude<PriceTier, "HOUSEHOLD">,
    Map<string, { id: string; amount: number }>
  > = { REGULAR: regularPrices, SPECIAL: specialPrices }
  const listIdByTier: Record<Exclude<PriceTier, "HOUSEHOLD">, string | null> = {
    REGULAR: tiers.REGULAR?.price_list_id ?? null,
    SPECIAL: tiers.SPECIAL?.price_list_id ?? null,
  }

  const plan: BatchPlan = {
    input: { variant_prices: [], list_updates: [], list_creates: [], units: [] },
    diffs: [],
    rejected: [],
    product_ids: [],
  }
  const touchedProducts = new Set<string>()
  // One entry per price list, so a 176-row save is 1 update call per tier
  // rather than 176.
  const listUpdatePrices = new Map<
    string,
    { id: string; amount: number; currency_code: string; variant_id: string }[]
  >()
  const listCreatePrices = new Map<
    string,
    { amount: number; currency_code: string; variant_id: string }[]
  >()

  for (const change of changes) {
    const state = states.get(change.variant_id)
    if (!state) {
      plan.rejected.push({
        variant_id: change.variant_id,
        message: "La presentación ya no existe.",
      })
      continue
    }
    touchedProducts.add(state.product_id)

    if (change.unit_of_sale) {
      plan.input.units.push({
        variant_id: change.variant_id,
        unit_of_sale: change.unit_of_sale,
      })
    }

    if (!change.prices) continue

    if (!state.price_set_id) {
      plan.rejected.push({
        variant_id: change.variant_id,
        message: "Esta presentación no tiene precios configurados todavía.",
      })
      continue
    }

    for (const tier of PRICE_TIERS) {
      const next = change.prices[tier]
      if (next === undefined) continue

      if (tier === "HOUSEHOLD") {
        const currentBase = state.base_prices.find(
          (price) => price.currency_code === PRODUCE_CURRENCY,
        )
        const previous = currentBase ? toCentimos(currentBase.amount) : null
        if (previous === next) continue

        // Replace semantics: hand back every currency, with CRC swapped.
        const rebuilt = state.base_prices.map((price) =>
          price.currency_code === PRODUCE_CURRENCY
            ? { ...price, amount: toMedusaAmount(next) }
            : price,
        )
        if (!currentBase) {
          rebuilt.push({
            id: "",
            amount: toMedusaAmount(next),
            currency_code: PRODUCE_CURRENCY,
          })
        }
        plan.input.variant_prices.push({
          id: state.id,
          prices: rebuilt.map((price) =>
            price.id
              ? { id: price.id, amount: price.amount, currency_code: price.currency_code }
              : { amount: price.amount, currency_code: price.currency_code },
          ),
        })
        plan.diffs.push({
          variant_id: state.id,
          variant_sku: state.sku,
          tier,
          price_list_id: null,
          previous_centimos: previous,
          next_centimos: next,
        })
        continue
      }

      const listId = listIdByTier[tier]
      if (!listId) {
        plan.rejected.push({ variant_id: change.variant_id, message: NO_TIER_LISTS })
        continue
      }
      const existing = existingByTier[tier].get(state.price_set_id)
      const previous = existing ? toCentimos(existing.amount) : null
      if (previous === next) continue

      if (existing) {
        const bucket = listUpdatePrices.get(listId) ?? []
        bucket.push({
          id: existing.id,
          amount: toMedusaAmount(next),
          currency_code: PRODUCE_CURRENCY,
          variant_id: state.id,
        })
        listUpdatePrices.set(listId, bucket)
      } else {
        const bucket = listCreatePrices.get(listId) ?? []
        bucket.push({
          amount: toMedusaAmount(next),
          currency_code: PRODUCE_CURRENCY,
          variant_id: state.id,
        })
        listCreatePrices.set(listId, bucket)
      }
      plan.diffs.push({
        variant_id: state.id,
        variant_sku: state.sku,
        tier,
        price_list_id: listId,
        previous_centimos: previous,
        next_centimos: next,
      })
    }
  }

  plan.input.list_updates = [...listUpdatePrices].map(([id, prices]) => ({ id, prices }))
  plan.input.list_creates = [...listCreatePrices].map(([id, prices]) => ({ id, prices }))
  plan.product_ids = [...touchedProducts].filter(Boolean)
  return plan
}
