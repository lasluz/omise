import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * Freezes the commercial context of an order at placement time into order
 * metadata. The stored value represents what happened WHEN the order was
 * placed — it is never recomputed from the customer's current group, because
 * Pablo can move customers between tiers later (that must not rewrite
 * history).
 *
 * Written keys (order.metadata):
 *   applied_tier            "HOUSEHOLD" | "REGULAR" | "SPECIAL"
 *   tier_customer_group_id  group that produced the price, when one applied
 *   tier_price_list_id      price list that produced it, when resolvable
 *   is_guest_order          customer had no registered account
 */

export type AppliedPriceTier = "HOUSEHOLD" | "REGULAR" | "SPECIAL"

export interface TierSnapshot {
  applied_tier: AppliedPriceTier
  tier_customer_group_id: string | null
  tier_price_list_id: string | null
  is_guest_order: boolean
}

export async function resolveTierSnapshot(
  container: MedusaContainer,
  customerId: string | null | undefined,
): Promise<TierSnapshot> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  if (!customerId) {
    return {
      applied_tier: "HOUSEHOLD",
      tier_customer_group_id: null,
      tier_price_list_id: null,
      is_guest_order: true,
    }
  }

  const { data: customers } = await query.graph({
    entity: "customer",
    fields: ["id", "has_account", "groups.id", "groups.metadata"],
    filters: { id: customerId },
  })
  const customer = customers[0] as
    | {
        id: string
        has_account: boolean
        groups?: { id: string; metadata: Record<string, unknown> | null }[]
      }
    | undefined

  const tierGroup = (customer?.groups ?? []).find(
    (g) => typeof g?.metadata?.price_tier === "string",
  )
  if (!customer || !tierGroup) {
    return {
      applied_tier: "HOUSEHOLD",
      tier_customer_group_id: null,
      tier_price_list_id: null,
      is_guest_order: !customer?.has_account,
    }
  }

  return {
    applied_tier: tierGroup.metadata!.price_tier as AppliedPriceTier,
    tier_customer_group_id: tierGroup.id,
    tier_price_list_id: await findPriceListForGroup(container, tierGroup.id),
    is_guest_order: !customer.has_account,
  }
}

/** The active price list whose customer-group rule targets this group. */
async function findPriceListForGroup(
  container: MedusaContainer,
  groupId: string,
): Promise<string | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: priceLists } = await query.graph({
    entity: "price_list",
    fields: ["id", "status", "price_list_rules.attribute", "price_list_rules.value"],
  })
  for (const pl of priceLists as {
    id: string
    status: string
    price_list_rules?: { attribute: string; value: unknown }[]
  }[]) {
    if (pl.status !== "active") continue
    const rule = (pl.price_list_rules ?? []).find(
      (r) => r.attribute === "customer.groups.id",
    )
    const values = Array.isArray(rule?.value) ? rule.value : [rule?.value]
    if (values.includes(groupId)) return pl.id
  }
  return null
}

/** Read-modify-write of order metadata; call only from sequential contexts. */
export async function writeOrderTierSnapshot(
  container: MedusaContainer,
  orderId: string,
): Promise<TierSnapshot | undefined> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "customer_id", "metadata"],
    filters: { id: orderId },
  })
  const order = orders[0] as
    | { id: string; customer_id: string | null; metadata: Record<string, unknown> | null }
    | undefined
  if (!order) {
    logger.warn(`order-tier-snapshot: order ${orderId} not found`)
    return undefined
  }

  const snapshot = await resolveTierSnapshot(container, order.customer_id)
  const orderService = container.resolve(Modules.ORDER)
  await orderService.updateOrders([
    { id: order.id, metadata: { ...(order.metadata ?? {}), ...snapshot } },
  ])
  logger.info(
    `order-tier-snapshot: ${order.id} -> ${snapshot.applied_tier}` +
      (snapshot.is_guest_order ? " (guest)" : ""),
  )
  return snapshot
}
