import { model } from "@medusajs/framework/utils"

/**
 * Append-only audit row for a price change (Pablo edits prices weekly and
 * must be able to answer who/when/old/new/tier — Medusa has no native price
 * audit). Amounts use bigNumber (never floats). previous_amount null = price
 * created; new_amount null = price deleted.
 */
export const PriceChange = model.define("price_change", {
  id: model.id().primaryKey(),
  variant_id: model.text(),
  variant_sku: model.text().nullable(),
  /** HOUSEHOLD (base price) | REGULAR | SPECIAL | UNKNOWN (unattributable) */
  tier: model.text(),
  price_list_id: model.text().nullable(),
  currency_code: model.text(),
  previous_amount: model.bigNumber().nullable(),
  new_amount: model.bigNumber().nullable(),
  /** Admin user id from the authenticated request, when available. */
  changed_by: model.text().nullable(),
  /** Where the change came from: admin-api | seed | exec */
  source: model.text(),
})
