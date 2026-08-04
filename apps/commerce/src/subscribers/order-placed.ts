import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { writeOrderTierSnapshot } from "../utils/order-tier-snapshot"
import { flagHighValueOrderWorkflow } from "../workflows/flag-high-value-order"

/**
 * Single order.placed subscriber, ON PURPOSE: both actions below do a
 * read-modify-write of order.metadata, so running them as separate
 * subscribers is a lost-update race. Sequential here: tier snapshot first
 * (price integrity), review flag second.
 */
export default async function orderPlacedHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  await writeOrderTierSnapshot(container, data.id)
  await flagHighValueOrderWorkflow(container).run({
    input: { orderId: data.id },
  })
}

export const config: SubscriberConfig = {
  event: "order.placed",
}
