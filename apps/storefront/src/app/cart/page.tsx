import Link from "next/link"
import { getCart } from "@/lib/cart"
import { formatAmount } from "@/lib/money"
import { updateLineItemAction } from "@/app/actions"

export const dynamic = "force-dynamic"

export default async function CartPage() {
  const cart = await getCart()
  const items = cart?.items ?? []

  if (!cart || items.length === 0) {
    return (
      <section className="py-16 text-center">
        <h1 className="text-2xl font-semibold">Your cart is empty</h1>
        <Link href="/products" className="mt-4 inline-block text-sm underline hover:text-brand-accent">
          Browse products
        </Link>
      </section>
    )
  }

  const currency = cart.currency_code ?? "usd"

  return (
    <section>
      <h1 className="text-2xl font-semibold tracking-tight">Cart</h1>
      <ul className="mt-8 divide-y divide-neutral-200">
        {items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 py-4">
            <div>
              <p className="text-sm font-medium">{item.product_title}</p>
              <p className="text-xs text-neutral-500">{item.variant_title}</p>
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

      {/* Totals come from Medusa — the storefront never computes money. */}
      <dl className="ml-auto mt-8 max-w-xs space-y-2 text-sm">
        <div className="flex justify-between">
          <dt className="text-neutral-500">Subtotal</dt>
          <dd>{formatAmount(cart.item_subtotal ?? 0, currency)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-neutral-500">Tax</dt>
          <dd>{formatAmount(cart.tax_total ?? 0, currency)}</dd>
        </div>
        <div className="flex justify-between border-t border-neutral-200 pt-2 text-base font-semibold">
          <dt>Total</dt>
          <dd>{formatAmount(cart.total ?? 0, currency)}</dd>
        </div>
      </dl>

      <div className="mt-8 flex justify-end">
        <Link
          href="/checkout"
          className="rounded-full bg-brand px-6 py-3 text-sm font-medium text-white hover:bg-brand-accent"
        >
          Checkout
        </Link>
      </div>
    </section>
  )
}
