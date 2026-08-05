import Link from "next/link"
import { completeCart } from "@/lib/checkout"
import { getCopy } from "@/lib/copy"

export const dynamic = "force-dynamic"

/**
 * Post-submission landing. Two modes:
 * - review=1 (Pablo flow): the order was SUBMITTED for review — copy says
 *   "recibido", never "confirmado"; payment comes after approval (ADR-0003).
 * - Stripe redirects (standard flow): attempts cart completion, but payment
 *   truth stays with the backend webhook — we only report.
 */
export default async function ConfirmedPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string; review?: string }>
}) {
  const { order: preconfirmed, review } = await searchParams
  const copy = getCopy()

  if (review === "1" && preconfirmed) {
    return (
      <Confirmation
        title={`${copy.order_received_title} ${copy.order_number} ${preconfirmed}`}
        subtitle={`${copy.order_received_body} ${copy.payment_after_approval}`}
        cta={copy.keep_shopping}
      />
    )
  }

  if (preconfirmed) {
    return <Confirmation title={`Order ${preconfirmed} confirmed`} cta={copy.keep_shopping} />
  }

  const result = await completeCart()
  if (result.status === "order") {
    return (
      <Confirmation title={`Order ${result.display} confirmed`} cta={copy.keep_shopping} />
    )
  }
  return (
    <Confirmation title="Payment received" subtitle={result.message} cta={copy.keep_shopping} />
  )
}

function Confirmation({
  title,
  subtitle,
  cta,
}: {
  title: string
  subtitle?: string
  cta: string
}) {
  return (
    <section className="py-16 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {subtitle ? (
        <p className="mx-auto mt-3 max-w-md text-sm text-neutral-600">{subtitle}</p>
      ) : null}
      <Link
        href="/products"
        className="mt-6 inline-block text-sm underline hover:text-brand-accent"
      >
        {cta}
      </Link>
    </section>
  )
}
