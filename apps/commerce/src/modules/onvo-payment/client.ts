import { MedusaError } from "@medusajs/framework/utils"

/**
 * Thin HTTP client for ONVO Pay's payment-intent API (ADR-0003 documents the
 * confirmed capabilities). Kept separate from the provider service so the
 * provider can be unit-tested against a fake client without touching fetch.
 *
 * Amounts crossing this boundary are ALWAYS integers in minor units
 * (500000 = ₡5,000.00). Conversion from Medusa's decimal majors happens in
 * `toMinorUnits`, and nowhere else.
 */

export const DEFAULT_ONVO_API_URL = "https://api.onvopay.com/v1"

/**
 * ONVO payment-intent lifecycle. The first five are the states ONVO documents
 * on the payment-intents page; `requires_capture` comes from the manual-capture
 * page and only ever appears for a card intent created with
 * `captureMethod: "manual"` (ADR-0003).
 *
 * Note there is no `failed` status: ONVO documents that a failed confirmation
 * returns the intent to `requires_payment_method`. Failure reaches us as the
 * `payment-intent.failed` *webhook event*, not as an intent state.
 *
 * The union stays strict so a typo in one of our own literals is a compile
 * error. Tolerance for states ONVO may add later lives in the mapper, which
 * takes a plain string — see `toSessionStatus`.
 */
export type OnvoIntentStatus =
  | "requires_payment_method"
  | "requires_action"
  | "processing"
  | "succeeded"
  | "canceled"
  | "requires_capture"

export type OnvoIntent = {
  id: string
  status: OnvoIntentStatus
  amount: number
  currency: string
  metadata?: Record<string, unknown> | null
}

export type OnvoRefund = {
  id: string
  status: string
  amount: number
}

export type OnvoClientOptions = {
  secretKey: string
  apiUrl?: string
}

/**
 * Converts a Medusa decimal major amount to ONVO minor units, refusing any
 * value that cannot round-trip. The classic ×100 float bug lives exactly
 * here, so the loss of precision is asserted rather than hoped for.
 */
export function toMinorUnits(majorAmount: number): number {
  const scaled = majorAmount * 100
  const minor = Math.round(scaled)
  if (Math.abs(minor - scaled) > 1e-6) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Monto no convertible a unidades menores sin pérdida: ${majorAmount}`,
    )
  }
  return minor
}

/** The subset of ONVO the provider needs; a seam for tests. */
export interface OnvoApi {
  createIntent(input: {
    amountMinor: number
    currency: string
    metadata?: Record<string, unknown>
  }): Promise<OnvoIntent>
  retrieveIntent(id: string): Promise<OnvoIntent>
  updateIntent(
    id: string,
    input: { amountMinor?: number; metadata?: Record<string, unknown> },
  ): Promise<OnvoIntent>
  captureIntent(id: string, amountMinor?: number): Promise<OnvoIntent>
  cancelIntent(id: string): Promise<OnvoIntent>
  refundIntent(id: string, amountMinor: number): Promise<OnvoRefund>
}

export class OnvoClient implements OnvoApi {
  readonly #secretKey: string
  readonly #apiUrl: string

  constructor(options: OnvoClientOptions) {
    this.#secretKey = options.secretKey
    this.#apiUrl = (options.apiUrl ?? DEFAULT_ONVO_API_URL).replace(/\/$/, "")
  }

  async #request<T>(
    path: string,
    init: { method: string; body?: unknown },
  ): Promise<T> {
    let res: Response
    try {
      res = await fetch(`${this.#apiUrl}${path}`, {
        method: init.method,
        headers: {
          Authorization: `Bearer ${this.#secretKey}`,
          "Content-Type": "application/json",
        },
        ...(init.body === undefined
          ? {}
          : { body: JSON.stringify(init.body) }),
      })
    } catch (e) {
      // Network-level failure: never swallow it into a "payment failed", the
      // money state is simply unknown from here.
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `ONVO inalcanzable (${init.method} ${path}): ${(e as Error).message}`,
      )
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "")
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `ONVO respondió ${res.status} a ${init.method} ${path}: ${body.slice(0, 300)}`,
      )
    }
    return (await res.json()) as T
  }

  createIntent(input: {
    amountMinor: number
    currency: string
    metadata?: Record<string, unknown>
  }): Promise<OnvoIntent> {
    return this.#request<OnvoIntent>("/payment-intents", {
      method: "POST",
      body: {
        amount: input.amountMinor,
        currency: input.currency.toUpperCase(),
        ...(input.metadata ? { metadata: input.metadata } : {}),
      },
    })
  }

  retrieveIntent(id: string): Promise<OnvoIntent> {
    return this.#request<OnvoIntent>(`/payment-intents/${id}`, { method: "GET" })
  }

  updateIntent(
    id: string,
    input: { amountMinor?: number; metadata?: Record<string, unknown> },
  ): Promise<OnvoIntent> {
    return this.#request<OnvoIntent>(`/payment-intents/${id}`, {
      method: "POST",
      body: {
        ...(input.amountMinor === undefined ? {} : { amount: input.amountMinor }),
        ...(input.metadata ? { metadata: input.metadata } : {}),
      },
    })
  }

  captureIntent(id: string, amountMinor?: number): Promise<OnvoIntent> {
    return this.#request<OnvoIntent>(`/payment-intents/${id}/capture`, {
      method: "POST",
      body: amountMinor === undefined ? {} : { amountToCapture: amountMinor },
    })
  }

  cancelIntent(id: string): Promise<OnvoIntent> {
    return this.#request<OnvoIntent>(`/payment-intents/${id}/cancel`, {
      method: "POST",
      body: {},
    })
  }

  refundIntent(id: string, amountMinor: number): Promise<OnvoRefund> {
    return this.#request<OnvoRefund>("/refunds", {
      method: "POST",
      body: { paymentIntentId: id, amount: amountMinor },
    })
  }
}
