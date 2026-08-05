import { model } from "@medusajs/framework/utils"

/**
 * Order ↔ ONVO payment-intent mapping (ADR-0003 option B: intent created at
 * approval). The webhook resolves orders through this table; the ONVO id is
 * the persisted transaction reference the brief requires.
 */
export const OnvoPayment = model.define("onvo_payment", {
  id: model.id().primaryKey(),
  order_id: model.text(),
  payment_intent_id: model.text().unique(),
  /** Minor units, as ONVO uses (500000 = ₡5,000.00). */
  amount_minor: model.bigNumber(),
  currency_code: model.text(),
  /** created | pending | paid | failed */
  status: model.text(),
  last_event_type: model.text().nullable(),
})
