import "server-only"
import type { HttpTypes } from "@medusajs/types"
import { medusa } from "./medusa"
import { getCart, getCartId } from "./cart"

/**
 * Checkout flow against Medusa: address → shipping method → payment session
 * → completion. Payment state is never decided here — the gateway webhook
 * received by the backend is the source of truth; the confirmed page merely
 * attempts completion and reports.
 */

export const STRIPE_PROVIDER_ID = "pp_stripe_stripe"
export const SYSTEM_PROVIDER_ID = "pp_system_default"

const CART_FIELDS =
  "*items,*items.variant,*items.product,*shipping_methods,+email,*shipping_address,*payment_collection,*payment_collection.payment_sessions"

export async function getCheckoutCart(): Promise<HttpTypes.StoreCart | undefined> {
  const id = await getCartId()
  if (!id) return undefined
  try {
    const { cart } = await medusa.store.cart.retrieve(id, { fields: CART_FIELDS })
    return cart
  } catch {
    return undefined
  }
}

export async function setCheckoutDetails(input: {
  email: string
  firstName: string
  lastName: string
  address: string
  city: string
  postalCode: string
  countryCode: string
}): Promise<void> {
  const id = await getCartId()
  if (!id) throw new Error("No cart")
  await medusa.store.cart.update(id, {
    email: input.email,
    shipping_address: {
      first_name: input.firstName,
      last_name: input.lastName,
      address_1: input.address,
      city: input.city,
      postal_code: input.postalCode,
      country_code: input.countryCode,
    },
  })
}

export async function listShippingOptions(): Promise<
  HttpTypes.StoreCartShippingOption[]
> {
  const id = await getCartId()
  if (!id) return []
  const { shipping_options } = await medusa.store.fulfillment.listCartOptions({
    cart_id: id,
  })
  return shipping_options
}

export async function selectShippingOption(optionId: string): Promise<void> {
  const id = await getCartId()
  if (!id) throw new Error("No cart")
  await medusa.store.cart.addShippingMethod(id, { option_id: optionId })
}

export async function listPaymentProviders(regionId: string): Promise<string[]> {
  const { payment_providers } = await medusa.store.payment.listPaymentProviders({
    region_id: regionId,
  })
  return payment_providers.map((p) => p.id)
}

/**
 * Initiate (or reuse) a payment session; returns the Stripe client secret
 * when the provider is Stripe, undefined for the system provider.
 */
export async function initiatePayment(
  cart: HttpTypes.StoreCart,
  providerId: string,
): Promise<string | undefined> {
  const collection = await medusa.store.payment.initiatePaymentSession(cart, {
    provider_id: providerId,
  })
  const session = collection.payment_collection?.payment_sessions?.find(
    (s) => s.provider_id === providerId,
  )
  const data = session?.data as { client_secret?: string } | undefined
  return data?.client_secret
}

export interface ReviewOrderInput {
  fullName: string
  phone: string
  email: string
  provinceCode: string
  provinceName: string
  address: string
  directions?: string
  notes?: string
  countryCode: string
}

export type ReviewOrderResult =
  | { status: "order"; display: string }
  | { status: "error"; message: string }

/**
 * Pablo review-first submission (ADR-0003 option B): one screen → order in
 * PENDING_REVIEW. No online charge here — payment is arranged after the
 * merchant approves. The backend enforces minimum + province coverage on
 * completion; we surface its Spanish messages verbatim.
 */
export async function submitReviewOrder(
  input: ReviewOrderInput,
): Promise<ReviewOrderResult> {
  const id = await getCartId()
  if (!id) return { status: "error", message: "No hay carrito activo." }

  try {
    await medusa.store.cart.update(id, {
      email: input.email,
      metadata: input.notes ? { delivery_notes: input.notes } : undefined,
      shipping_address: {
        first_name: input.fullName,
        last_name: "",
        phone: input.phone,
        province: input.provinceCode,
        city: input.provinceName,
        address_1: input.address,
        address_2: input.directions || undefined,
        country_code: input.countryCode,
      },
    })
    const options = await listShippingOptions()
    if (options.length === 0) {
      return { status: "error", message: "No hay método de entrega configurado." }
    }
    await medusa.store.cart.addShippingMethod(id, { option_id: options[0]!.id })

    const { cart } = await medusa.store.cart.retrieve(id, { fields: CART_FIELDS })
    await initiatePayment(cart, SYSTEM_PROVIDER_ID)

    const result = await medusa.store.cart.complete(id)
    if (result.type === "order") {
      return {
        status: "order",
        display: `#${result.order.display_id ?? result.order.id}`,
      }
    }
    return {
      status: "error",
      message: result.error?.message ?? "No se pudo enviar el pedido.",
    }
  } catch (e) {
    return {
      status: "error",
      message:
        (e as { message?: string }).message ?? "No se pudo enviar el pedido.",
    }
  }
}

export type CompletionResult =
  | { status: "order"; orderId: string; display: string }
  | { status: "pending"; message: string }

/**
 * Attempt cart completion after payment. If the gateway webhook already
 * completed it (browser closed mid-redirect), or payment is still settling,
 * report pending rather than failing — the webhook remains the truth.
 */
export async function completeCart(): Promise<CompletionResult> {
  const id = await getCartId()
  if (!id) return { status: "pending", message: "No active cart — if you paid, your order is being processed." }
  try {
    const result = await medusa.store.cart.complete(id)
    if (result.type === "order") {
      return {
        status: "order",
        orderId: result.order.id,
        display: `#${result.order.display_id ?? result.order.id}`,
      }
    }
    return {
      status: "pending",
      message: result.error?.message ?? "Payment not confirmed yet.",
    }
  } catch {
    return {
      status: "pending",
      message:
        "Your payment was received and the order is being finalized. Check your email for confirmation.",
    }
  }
}
