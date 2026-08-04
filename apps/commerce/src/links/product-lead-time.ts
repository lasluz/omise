import { defineLink } from "@medusajs/framework/utils"
import ProductModule from "@medusajs/medusa/product"
import MadeToOrderModule from "../modules/made-to-order"

/**
 * Joins the custom lead-time record to a core Product without touching the
 * product table — the upgrade-safe extension mechanism (link table owned by
 * us, core schema untouched).
 */
export default defineLink(
  ProductModule.linkable.product,
  MadeToOrderModule.linkable.productLeadTime,
)
