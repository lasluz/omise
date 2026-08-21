import { model } from "@medusajs/framework/utils"

import { UNITS_OF_SALE } from "../../../utils/cabys-catalog"

/**
 * How one variant is sold, linked 1:1 to a core ProductVariant.
 *
 * This hangs off the VARIANT, not the product, because ADR-0009 makes the
 * unit of sale a variant: the same tomato sells by the kilo and by the 2 kg
 * tray, each with its own tier prices.
 *
 * `pack_size` / `pack_unit` are the equivalence behind the sale unit — the
 * customer buys one saco, the route planner needs the 45 kg. The customer
 * never sees them; they exist for route weight and price-per-kilo comparison.
 */
export const ProducePresentation = model.define("produce_presentation", {
  id: model.id().primaryKey(),

  unit_of_sale: model.enum([...UNITS_OF_SALE]),

  /** How much of `pack_unit` one unit of sale amounts to. Integer or nothing. */
  pack_size: model.number().nullable(),

  pack_unit: model.enum([...UNITS_OF_SALE]).nullable(),
})
