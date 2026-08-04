import Link from "next/link"
import { getBrand } from "@/brand"
import {
  getCheckoutCart,
  initiatePayment,
  listPaymentProviders,
  listShippingOptions,
  STRIPE_PROVIDER_ID,
  SYSTEM_PROVIDER_ID,
} from "@/lib/checkout"
import { formatAmount } from "@/lib/money"
import { selectShippingAction, setDetailsAction, placeTestOrderAction } from "./actions"
import { StripePayment } from "./stripe-payment"

export const dynamic = "force-dynamic"

export default async function CheckoutPage() {
  const brand = getBrand()
  const cart = await getCheckoutCart()

  if (!cart || !cart.items?.length) {
    return (
      <section className="py-16 text-center">
        <h1 className="text-2xl font-semibold">Nothing to check out</h1>
        <Link href="/products" className="mt-4 inline-block text-sm underline">
          Browse products
        </Link>
      </section>
    )
  }

  const currency = cart.currency_code ?? "usd"
  const hasDetails = Boolean(cart.email && cart.shipping_address?.address_1)
  const hasShipping = Boolean(cart.shipping_methods?.length)

  return (
    <section className="mx-auto max-w-xl">
      <h1 className="text-2xl font-semibold tracking-tight">Checkout</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Total: {formatAmount(cart.total ?? 0, currency)} — computed by the commerce backend.
      </p>

      {!hasDetails ? (
        <form action={setDetailsAction} className="mt-8 space-y-3">
          <h2 className="font-medium">Contact & shipping address</h2>
          {(
            [
              ["email", "Email", "buyer@example.com"],
              ["firstName", "First name", "Ada"],
              ["lastName", "Last name", "Lovelace"],
              ["address", "Address", "1 Main St"],
              ["city", "City", "Brooklyn"],
              ["postalCode", "Postal code", "11201"],
            ] as const
          ).map(([name, label, placeholder]) => (
            <label key={name} className="block text-sm">
              {label}
              <input
                name={name}
                placeholder={placeholder}
                required
                className="mt-1 w-full rounded border border-neutral-300 px-3 py-2"
              />
            </label>
          ))}
          <label className="block text-sm">
            Country
            <select name="countryCode" className="mt-1 w-full rounded border border-neutral-300 px-3 py-2">
              {(cart.region?.countries ?? []).map((c) => (
                <option key={c.iso_2} value={c.iso_2 ?? ""}>
                  {c.display_name}
                </option>
              ))}
            </select>
          </label>
          <button className="mt-2 w-full rounded-full bg-brand px-6 py-3 text-sm font-medium text-white hover:bg-brand-accent">
            Continue to shipping
          </button>
        </form>
      ) : !hasShipping ? (
        <ShippingStep />
      ) : (
        <PaymentStep cart={cart} />
      )}
    </section>
  )
}

async function ShippingStep() {
  const options = await listShippingOptions()
  return (
    <form action={selectShippingAction} className="mt-8 space-y-3">
      <h2 className="font-medium">Shipping method</h2>
      {options.map((option, i) => (
        <label key={option.id} className="flex items-center gap-3 rounded border border-neutral-200 px-4 py-3 text-sm">
          <input type="radio" name="optionId" value={option.id} defaultChecked={i === 0} required />
          <span>{option.name}</span>
          <span className="ml-auto text-neutral-500">
            {formatAmount(option.amount ?? 0, "usd")}
          </span>
        </label>
      ))}
      {options.length === 0 ? (
        <p className="text-sm text-red-600">
          No shipping options for this region — add one in Medusa Admin (Settings → Locations & Shipping).
        </p>
      ) : (
        <button className="w-full rounded-full bg-brand px-6 py-3 text-sm font-medium text-white hover:bg-brand-accent">
          Continue to payment
        </button>
      )}
    </form>
  )
}

async function PaymentStep({ cart }: { cart: NonNullable<Awaited<ReturnType<typeof getCheckoutCart>>> }) {
  const providers = await listPaymentProviders(cart.region_id ?? "")
  const useStripe = providers.includes(STRIPE_PROVIDER_ID)

  if (useStripe) {
    const clientSecret = await initiatePayment(cart, STRIPE_PROVIDER_ID)
    return (
      <div className="mt-8">
        <h2 className="font-medium">Payment</h2>
        <div className="mt-4">
          {clientSecret ? (
            <StripePayment clientSecret={clientSecret} />
          ) : (
            <p className="text-sm text-red-600">Could not initialize the Stripe session.</p>
          )}
        </div>
      </div>
    )
  }

  // No gateway configured: dev/test path via Medusa's system provider.
  await initiatePayment(cart, SYSTEM_PROVIDER_ID)
  return (
    <form action={placeTestOrderAction} className="mt-8">
      <h2 className="font-medium">Payment</h2>
      <p className="mt-2 text-sm text-neutral-500">
        No payment gateway configured — using the test provider (dev only).
      </p>
      <button className="mt-4 w-full rounded-full bg-brand px-6 py-3 text-sm font-medium text-white hover:bg-brand-accent">
        Place order (test)
      </button>
    </form>
  )
}
