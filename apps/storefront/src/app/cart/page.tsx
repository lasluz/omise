import Link from "next/link"
import { getBrand } from "@/brand"
import { getCart } from "@/lib/cart"
import { formatAmount } from "@/lib/money"
import { getCopy } from "@/lib/copy"
import { getPabloConfig } from "@/lib/pablo-config"
import { updateLineItemAction } from "@/app/actions"

export const dynamic = "force-dynamic"

export default async function CartPage() {
  const brand = getBrand()
  const copy = getCopy()
  const cart = await getCart()
  const items = cart?.items ?? []

  if (!cart || items.length === 0) {
    return (
      <section className="py-16 text-center">
        <h1 className="text-2xl font-semibold">{copy.cart_empty}</h1>
        <Link href="/products" className="mt-4 inline-block text-sm underline hover:text-brand-accent">
          {copy.browse}
        </Link>
      </section>
    )
  }

  const currency = cart.currency_code ?? "usd"
  const reviewFirst = brand.checkoutFlow === "review-first"
  const config = reviewFirst ? await getPabloConfig() : undefined
  const subtotal = cart.item_subtotal ?? 0
  // PROVISIONAL rule (backend-enforced too): minimum applies to the pre-tax
  // product subtotal.
  const missing = config ? Math.max(0, config.minimum_order - subtotal) : 0
  const belowMinimum = missing > 0

  return (
    <section>
      <h1 className="text-2xl font-semibold tracking-tight">{copy.cart_title}</h1>
      <ul className="mt-8 divide-y divide-neutral-200">
        {items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 py-4">
            <div>
              <p className="text-sm font-medium">{item.product_title}</p>
              <p className="text-xs text-neutral-500">{item.variant_title}</p>
              <p className="mt-1 text-xs text-neutral-500">
                {formatAmount(item.unit_price ?? 0, currency)} c/u
              </p>
            </div>
            <div className="flex items-center gap-4">
              <form action={updateLineItemAction.bind(null, item.id, item.quantity - 1)}>
                <button className="h-7 w-7 rounded-full border border-neutral-300 text-sm hover:border-brand">
                  −
                </button>
              </form>
              <span className="w-6 text-center text-sm">{item.quantity}</span>
              <form action={updateLineItemAction.bind(null, item.id, item.quantity + 1)}>
                <button className="h-7 w-7 rounded-full border border-neutral-300 text-sm hover:border-brand">
                  +
                </button>
              </form>
              <span className="w-24 text-right text-sm">
                {formatAmount(item.total ?? 0, currency)}
              </span>
            </div>
          </li>
        ))}
      </ul>

      {/* Totals come from Medusa — the storefront never computes money
          (the minimum "missing" hint is display-only; backend re-enforces). */}
      <dl className="ml-auto mt-8 max-w-xs space-y-2 text-sm">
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
          <dd>
            {reviewFirst || (cart.shipping_total ?? 0) === 0
              ? copy.free
              : formatAmount(cart.shipping_total ?? 0, currency)}
          </dd>
        </div>
        <div className="flex justify-between border-t border-neutral-200 pt-2 text-base font-semibold">
          <dt>{copy.total}</dt>
          <dd>{formatAmount(cart.total ?? 0, currency)}</dd>
        </div>
      </dl>

      <div className="mt-8 flex flex-col items-end gap-3">
        {belowMinimum && config ? (
          <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {copy.minimum_missing(
              formatAmount(missing, currency),
              formatAmount(config.minimum_order, currency),
            )}
          </p>
        ) : null}
        {belowMinimum ? (
          <span
            aria-disabled
            className="cursor-not-allowed rounded-full bg-neutral-300 px-6 py-3 text-sm font-medium text-white"
          >
            {copy.checkout}
          </span>
        ) : (
          <Link
            href="/checkout"
            className="rounded-full bg-brand px-6 py-3 text-sm font-medium text-white hover:bg-brand-accent"
          >
            {copy.checkout}
          </Link>
        )}
      </div>
    </section>
  )
}
