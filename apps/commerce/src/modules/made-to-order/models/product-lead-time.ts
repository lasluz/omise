import { model } from "@medusajs/framework/utils"

/**
 * Per-product production lead time for made-to-order goods (spike proof 9:
 * a custom data model WITHOUT patching Medusa core). Linked 1:1 to a core
 * Product via the module link in src/links/product-lead-time.ts.
 */
export const ProductLeadTime = model.define("product_lead_time", {
  id: model.id().primaryKey(),
  lead_time_days: model.number(),
  note: model.text().nullable(),
})
