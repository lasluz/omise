import Link from "next/link"
import { completeCart } from "@/lib/checkout"

export const dynamic = "force-dynamic"

/**
 * Post-payment landing. For Stripe redirects this attempts cart completion,
 * but payment truth stays with the backend webhook: if the webhook already
 * completed the order (or payment is still settling) we report accordingly
 * instead of erroring.
 */
export default async function ConfirmedPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string }>
}) {
  const { order: preconfirmed } = await searchParams

  if (preconfirmed) {
    return <Confirmation title={`Order ${preconfirmed} confirmed`} />
  }

  const result = await completeCart()
  if (result.status === "order") {
    return <Confirmation title={`Order ${result.display} confirmed`} />
  }
  return (
    <Confirmation
      title="Payment received"
      subtitle={result.message}
    />
  )
}

function Confirmation({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <section className="py-16 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {subtitle ? <p className="mt-3 text-sm text-neutral-500">{subtitle}</p> : null}
      <p className="mt-4 text-sm text-neutral-600">Thank you for your purchase.</p>
      <Link href="/products" className="mt-6 inline-block text-sm underline hover:text-brand-accent">
        Continue shopping
      </Link>
    </section>
  )
}
