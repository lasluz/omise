"use client"

import { useState } from "react"
import { loadStripe } from "@stripe/stripe-js"
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js"

/**
 * Stripe Elements payment step. Confirmation redirects to /checkout/confirmed;
 * the storefront never treats that redirect as payment truth — the backend
 * webhook is authoritative, the confirmed page only reports.
 */

const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
const stripePromise = publishableKey ? loadStripe(publishableKey) : null

function PaymentForm() {
  const stripe = useStripe()
  const elements = useElements()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!stripe || !elements) return
        setSubmitting(true)
        setError(null)
        const { error: stripeError } = await stripe.confirmPayment({
          elements,
          confirmParams: {
            return_url: `${window.location.origin}/checkout/confirmed`,
          },
        })
        // Only reached on immediate failure — success navigates away.
        if (stripeError) setError(stripeError.message ?? "Payment failed")
        setSubmitting(false)
      }}
    >
      <PaymentElement />
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
      <button
        type="submit"
        disabled={!stripe || submitting}
        className="mt-6 w-full rounded-full bg-brand px-6 py-3 text-sm font-medium text-white hover:bg-brand-accent disabled:bg-neutral-300"
      >
        {submitting ? "Processing…" : "Pay now"}
      </button>
    </form>
  )
}

export function StripePayment({ clientSecret }: { clientSecret: string }) {
  if (!stripePromise) {
    return (
      <p className="text-sm text-red-600">
        NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is not set — cannot render the payment form.
      </p>
    )
  }
  return (
    <Elements stripe={stripePromise} options={{ clientSecret }}>
      <PaymentForm />
    </Elements>
  )
}
