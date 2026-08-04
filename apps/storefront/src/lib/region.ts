import "server-only"
import type { HttpTypes } from "@medusajs/types"
import { medusa } from "./medusa"
import { getBrand } from "@/brand"

/**
 * Resolve the Medusa region the active brand sells in, by currency. Pricing
 * in Medusa v2 is region-scoped — every product/cart call needs a region_id
 * or prices come back empty. Cached per server process; regions change
 * rarely and only via admin.
 */
let cached: HttpTypes.StoreRegion | undefined

export async function getRegion(): Promise<HttpTypes.StoreRegion> {
  if (cached) return cached
  const brand = getBrand()
  const { regions } = await medusa.store.region.list()
  const region = regions.find((r) => r.currency_code === brand.currency)
  if (!region) {
    throw new Error(
      `No Medusa region with currency "${brand.currency}" (brand "${brand.id}"). ` +
        `Create one in Medusa Admin → Settings → Regions.`,
    )
  }
  cached = region
  return region
}
