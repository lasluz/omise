import "server-only"
import { cookies } from "next/headers"
import type { HttpTypes } from "@medusajs/types"
import { medusa } from "./medusa"
import { getRegion } from "./region"

/**
 * Cart state lives in Medusa; the storefront holds only the cart id in a
 * cookie. Totals are never computed here — Medusa is authoritative (spike
 * proof 4).
 */

const CART_COOKIE = "_omise_cart_id"

/** Fields needed to render the cart with line items and authoritative totals. */
const CART_FIELDS = "*items,*items.variant,*items.product"

export async function getCartId(): Promise<string | undefined> {
  const jar = await cookies()
  return jar.get(CART_COOKIE)?.value
}

async function setCartId(id: string): Promise<void> {
  const jar = await cookies()
  jar.set(CART_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  })
}

/** Callable from server actions/route handlers only (cookie mutation). */
export async function clearCartId(): Promise<void> {
  const jar = await cookies()
  jar.delete(CART_COOKIE)
}

export async function getCart(): Promise<HttpTypes.StoreCart | undefined> {
  const id = await getCartId()
  if (!id) return undefined
  try {
    const { cart } = await medusa.store.cart.retrieve(id, { fields: CART_FIELDS })
    // A completed cart is an order now; server components can't clear the
    // cookie, so filter here and let the next action overwrite it.
    if (cart.completed_at) return undefined
    return cart
  } catch {
    // Stale cookie (cart purged / db reset) — treat as no cart rather than 500.
    return undefined
  }
}

export async function getOrCreateCart(): Promise<HttpTypes.StoreCart> {
  const existing = await getCart()
  if (existing) return existing
  const region = await getRegion()
  // Single-country regions (CR) get the country stamped at creation so taxes
  // (IVA line) calculate in the cart BEFORE the customer types an address.
  const country =
    region.countries?.length === 1 ? region.countries[0]?.iso_2 : undefined
  const { cart } = await medusa.store.cart.create({
    region_id: region.id,
    ...(country ? { shipping_address: { country_code: country } } : {}),
  })
  await setCartId(cart.id)
  return cart
}

export async function addToCart(variantId: string, quantity = 1): Promise<HttpTypes.StoreCart> {
  const cart = await getOrCreateCart()
  const { cart: updated } = await medusa.store.cart.createLineItem(
    cart.id,
    { variant_id: variantId, quantity },
    { fields: CART_FIELDS },
  )
  return updated
}

export async function updateLineItem(
  lineId: string,
  quantity: number,
): Promise<HttpTypes.StoreCart | undefined> {
  const id = await getCartId()
  if (!id) return undefined
  if (quantity <= 0) {
    await medusa.store.cart.deleteLineItem(id, lineId)
    const { cart } = await medusa.store.cart.retrieve(id, { fields: CART_FIELDS })
    return cart
  }
  const { cart } = await medusa.store.cart.updateLineItem(
    id,
    lineId,
    { quantity },
    { fields: CART_FIELDS },
  )
  return cart
}
