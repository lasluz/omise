import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listProducePriceRows } from "../../../utils/produce-prices"

/**
 * Rows for Pablo's price screen: one per variant, the three CRC tier prices
 * together. Admin-authenticated by Medusa's /admin protection.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const rows = await listProducePriceRows(req.scope)
  res.json({ rows })
}
