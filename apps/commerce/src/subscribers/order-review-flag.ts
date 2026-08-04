import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { flagHighValueOrderWorkflow } from "../workflows/flag-high-value-order"

/** Runs the high-value review workflow on every placed order. */
export default async function orderReviewFlagHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  await flagHighValueOrderWorkflow(container).run({
    input: { orderId: data.id },
  })
}

export const config: SubscriberConfig = {
  event: "order.placed",
}
