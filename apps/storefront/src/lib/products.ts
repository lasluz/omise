import "server-only"
import type { HttpTypes } from "@medusajs/types"
import { medusa } from "./medusa"
import { getRegion } from "./region"

/** Fields that make variant prices come back region-calculated. */
const PRODUCT_FIELDS = "*variants.calculated_price,+variants.inventory_quantity"

export async function listProducts(q?: string): Promise<HttpTypes.StoreProduct[]> {
  const region = await getRegion()
  const { products } = await medusa.store.product.list({
    region_id: region.id,
    fields: PRODUCT_FIELDS,
    limit: 50,
    ...(q?.trim() ? { q: q.trim() } : {}),
  })
  return products
}

export async function getProductByHandle(
  handle: string,
): Promise<HttpTypes.StoreProduct | undefined> {
  const region = await getRegion()
  const { products } = await medusa.store.product.list({
    handle,
    region_id: region.id,
    fields: PRODUCT_FIELDS,
    limit: 1,
  })
  return products[0]
}
