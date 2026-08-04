import type { StorefrontConfig } from "./types"
import { omiseDemo } from "./brands/omise-demo"
import { verde } from "./brands/verde"

const BRANDS: Record<string, StorefrontConfig> = {
  [omiseDemo.id]: omiseDemo,
  [verde.id]: verde,
}

/**
 * Resolve the active brand from STOREFRONT_BRAND. Fails loud on an unknown
 * value: silently falling back to a default brand would ship the wrong store.
 */
export function getBrand(): StorefrontConfig {
  const id = process.env.STOREFRONT_BRAND ?? "omise-demo"
  const brand = BRANDS[id]
  if (!brand) {
    throw new Error(
      `Unknown STOREFRONT_BRAND "${id}". Known brands: ${Object.keys(BRANDS).join(", ")}`,
    )
  }
  return brand
}

export type { StorefrontConfig } from "./types"
