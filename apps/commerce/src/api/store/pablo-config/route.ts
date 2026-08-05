import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { PABLO_CONFIG, PABLO_PROVINCES } from "../../../utils/pablo-config"

/**
 * Public client config for the Pablo storefront: the SINGLE source of truth
 * for the order minimum and covered provinces. The storefront renders these
 * rules; enforcement stays in the completion guard (middlewares.ts).
 */
export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  res.json({
    minimum_order: PABLO_CONFIG.MINIMUM_ORDER_CRC,
    minimum_rule: PABLO_CONFIG.MINIMUM_RULE,
    currency: PABLO_CONFIG.CURRENCY,
    provinces: PABLO_PROVINCES,
  })
}
