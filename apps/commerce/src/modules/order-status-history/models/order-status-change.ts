import { model } from "@medusajs/framework/utils"

/**
 * Append-only log of operational order-state transitions (Pablo flow,
 * ADR-0003). One row per transition — the raw material for the future KPIs
 * (time between states, rejection rate) without a dashboard yet.
 * from_status null = initial state stamp at order placement.
 */
export const OrderStatusChange = model.define("order_status_change", {
  id: model.id().primaryKey(),
  order_id: model.text(),
  from_status: model.text().nullable(),
  to_status: model.text(),
  /** Admin user id, or null for system/customer-originated transitions. */
  actor_id: model.text().nullable(),
  /** storefront | admin-api | onvo-webhook | system */
  source: model.text(),
  reason: model.text().nullable(),
})
