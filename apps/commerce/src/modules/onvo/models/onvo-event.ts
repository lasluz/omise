import { model } from "@medusajs/framework/utils"

/**
 * Processed-webhook ledger: one row per (event type, intent) — the
 * idempotency mechanism. ONVO's payload has no event id, so the dedup key
 * is derived; duplicates and out-of-order deliveries insert nothing and
 * cause no side effects.
 */
export const OnvoEvent = model.define("onvo_event", {
  id: model.id().primaryKey(),
  event_key: model.text().unique(),
  type: model.text(),
  payment_intent_id: model.text().nullable(),
  order_id: model.text().nullable(),
})
