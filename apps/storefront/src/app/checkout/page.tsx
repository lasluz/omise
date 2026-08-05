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
import { getCopy } from "@/lib/copy"
import { getPabloConfig } from "@/lib/pablo-config"
import {
  selectShippingAction,
  setDetailsAction,
  placeTestOrderAction,
  submitPabloOrderAction,
} from "./actions"
import { StripePayment } from "./stripe-payment"

export const dynamic = "force-dynamic"

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const brand = getBrand()
  const copy = getCopy()
  const { error } = await searchParams
  const cart = await getCheckoutCart()

  if (!cart || !cart.items?.length) {
    return (
      <section className="py-16 text-center">
        <h1 className="text-2xl font-semibold">{copy.cart_empty}</h1>
        <Link href="/products" className="mt-4 inline-block text-sm underline">
          {copy.browse}
        </Link>
      </section>
    )
  }

  if (brand.checkoutFlow === "review-first") {
    return <PabloCheckout cart={cart} error={error} />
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

/**
 * Single-screen review-first checkout (Pablo, ADR-0003 option B): summary +
 * one form. No online charge here — the order lands as PENDING_REVIEW and
 * payment is arranged after approval.
 */
async function PabloCheckout({
  cart,
  error,
}: {
  cart: NonNullable<Awaited<ReturnType<typeof getCheckoutCart>>>
  error?: string
}) {
  const copy = getCopy()
  const config = await getPabloConfig()
  const currency = cart.currency_code ?? "crc"
  const subtotal = cart.item_subtotal ?? 0
  const missing = config ? Math.max(0, config.minimum_order - subtotal) : 0

  return (
    <section className="mx-auto max-w-xl">
      <h1 className="text-2xl font-semibold tracking-tight">{copy.checkout_title}</h1>

      <ul className="mt-6 divide-y divide-neutral-100 text-sm">
        {(cart.items ?? []).map((item) => (
          <li key={item.id} className="flex justify-between py-2">
            <span>
              {item.quantity} × {item.product_title}{" "}
              <span className="text-neutral-500">({item.variant_title})</span>
            </span>
            <span>{formatAmount(item.total ?? 0, currency)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-3 space-y-1 border-t border-neutral-200 pt-3 text-sm">
        <div className="flex justify-between">
          <dt className="text-neutral-500">{copy.subtotal}</dt>
          <dd>{formatAmount(subtotal, currency)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-neutral-500">{copy.tax}</dt>
          <dd>{formatAmount(cart.tax_total ?? 0, currency)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-neutral-500">{copy.shipping}</dt>
          <dd>{copy.free}</dd>
        </div>
        <div className="flex justify-between pt-1 text-base font-semibold">
          <dt>{copy.total}</dt>
          <dd>{formatAmount(cart.total ?? 0, currency)}</dd>
        </div>
      </dl>

      {missing > 0 && config ? (
        <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {copy.minimum_missing(
            formatAmount(missing, currency),
            formatAmount(config.minimum_order, currency),
          )}
        </p>
      ) : null}
      {error ? (
        <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      ) : null}

      <form action={submitPabloOrderAction} className="mt-8 space-y-3">
        <h2 className="font-medium">{copy.contact_block}</h2>
        <label className="block text-sm">
          {copy.full_name}
          <input name="fullName" required className="mt-1 w-full rounded border border-neutral-300 px-3 py-2" />
        </label>
        <label className="block text-sm">
          {copy.phone}
          <input name="phone" type="tel" required placeholder="8888-8888" className="mt-1 w-full rounded border border-neutral-300 px-3 py-2" />
        </label>
        <label className="block text-sm">
          {copy.email}
          <input name="email" type="email" required className="mt-1 w-full rounded border border-neutral-300 px-3 py-2" />
        </label>
        <label className="block text-sm">
          {copy.province}
          <select name="province" required defaultValue="" className="mt-1 w-full rounded border border-neutral-300 px-3 py-2">
            <option value="" disabled>
              {copy.province_placeholder}
            </option>
            {Object.entries(config?.provinces ?? {}).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          {copy.address}
          <input name="address" required placeholder={copy.address_hint} className="mt-1 w-full rounded border border-neutral-300 px-3 py-2" />
        </label>
        <label className="block text-sm">
          {copy.directions}
          <input name="directions" className="mt-1 w-full rounded border border-neutral-300 px-3 py-2" />
        </label>
        <label className="block text-sm">
          {copy.notes}
          <textarea name="notes" rows={2} className="mt-1 w-full rounded border border-neutral-300 px-3 py-2" />
        </label>
        <p className="text-xs text-neutral-500">{copy.payment_after_approval}</p>
        <button
          disabled={missing > 0}
          className="mt-2 w-full rounded-full bg-brand px-6 py-3 text-sm font-medium text-white hover:bg-brand-accent disabled:cursor-not-allowed disabled:bg-neutral-300"
        >
          {copy.submit_order}
        </button>
      </form>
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
