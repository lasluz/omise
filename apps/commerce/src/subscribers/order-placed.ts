import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { writeOrderTierSnapshot } from "../utils/order-tier-snapshot"
import { flagHighValueOrderWorkflow } from "../workflows/flag-high-value-order"
import { initializeOrderFlow } from "../utils/pablo-order-flow"
import { PABLO_CONFIG } from "../utils/pablo-config"

/**
 * Single order.placed subscriber, ON PURPOSE: every action below does a
 * read-modify-write of order.metadata, so running them as separate
 * subscribers is a lost-update race. Sequential: tier snapshot first (price
 * integrity), operational-flow init second, review flag last.
 *
 * The Pablo operational flow (PENDING_REVIEW…) initializes only for CRC
 * orders — provisional client gating until the white-label config carries a
 * per-client flow flag.
 */
export default async function orderPlacedHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  await writeOrderTierSnapshot(container, data.id)

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "currency_code"],
    filters: { id: data.id },
  })
  if (orders[0]?.currency_code === PABLO_CONFIG.CURRENCY) {
    await initializeOrderFlow(container, data.id, { source: "storefront" })
  }

  await flagHighValueOrderWorkflow(container).run({
    input: { orderId: data.id },
  })
}

export const config: SubscriberConfig = {
  event: "order.placed",
}
