import {
  AbstractPaymentProvider,
  BigNumber,
  MedusaError,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/framework/types"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import {
  OnvoClient,
  toMinorUnits,
  type OnvoApi,
  type OnvoIntent,
  type OnvoIntentStatus,
} from "./client"

/**
 * ONVO Pay as a native Medusa payment provider (ADR-0006).
 *
 * Why this exists: without it Medusa's own `payment` records are never
 * created, so `order.payment_status` stays `not_paid` forever and every
 * financial report out of Medusa is wrong — even after ONVO confirms the
 * money arrived.
 *
 * Charge model (ADR-0003 option B): nobody pays before Pablo approves, and
 * **the webhook is the source of truth**, never the browser. ONVO's manual
 * capture is card-only and explicitly unavailable for SINPE Móvil, which is
 * the dominant method here — so intents are auto-capturing and this provider
 * treats authorization as *asynchronous*: `authorizePayment` reports
 * `pending_authorization` until ONVO says `succeeded`. `capturePayment` does
 * not call a capture API that SINPE does not have; it confirms the intent
 * already succeeded.
 *
 * Amounts crossing into ONVO are integers in minor units, converted in
 * exactly one place (`toMinorUnits`).
 */

export type OnvoProviderOptions = {
  secretKey: string
  apiUrl?: string
}

type InjectedDependencies = {
  logger: Logger
}

/** What we persist on the session/payment `data`. Never secrets — it is public. */
type OnvoPaymentData = {
  id: string
  status: OnvoIntentStatus
  amount: number
  currency: string
}

function intentToData(intent: OnvoIntent): OnvoPaymentData {
  return {
    id: intent.id,
    status: intent.status,
    amount: intent.amount,
    currency: intent.currency,
  }
}

/**
 * ONVO intent lifecycle → Medusa session status.
 *
 * The one that is easy to get wrong is `requires_action`: that is a card
 * intent waiting on 3DS authentication from the customer. Medusa has
 * REQUIRES_MORE for exactly this, and reporting it as "pending" instead would
 * leave the storefront with nothing to prompt, so the payment hangs forever.
 *
 * `requires_payment_method` covers both the initial state and a failed
 * confirmation — ONVO does not distinguish them, so this maps to "not paid
 * yet" rather than an error. Real failure arrives as a webhook event.
 *
 * Takes a plain `string`, not the union: an undocumented state ONVO adds later
 * must degrade safely at runtime instead of crashing the webhook, while our
 * own literals stay compile-checked against `OnvoIntentStatus`.
 */
function toSessionStatus(status: string): PaymentSessionStatus {
  switch (status) {
    case "succeeded":
      return PaymentSessionStatus.CAPTURED
    case "requires_capture":
      return PaymentSessionStatus.AUTHORIZED
    case "canceled":
      return PaymentSessionStatus.CANCELED
    case "requires_action":
      return PaymentSessionStatus.REQUIRES_MORE
    case "requires_payment_method":
    case "processing":
    default:
      // SINPE sits in `processing` while the customer completes the transfer
      // out of band. An unrecognised state lands here too: never claim money
      // arrived on the strength of a status we do not know.
      return PaymentSessionStatus.PENDING_AUTHORIZATION
  }
}

class OnvoPaymentProviderService extends AbstractPaymentProvider<OnvoProviderOptions> {
  static identifier = "onvo"

  protected readonly logger_: Logger
  protected readonly client_: OnvoApi

  static validateOptions(options: Record<string, unknown>): void {
    if (!options?.secretKey) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "ONVO payment provider: falta `secretKey` (ONVO_SECRET_KEY).",
      )
    }
  }

  constructor(
    container: InjectedDependencies,
    options: OnvoProviderOptions,
    // Test seam: the real client is built from options unless one is injected.
    client?: OnvoApi,
  ) {
    super(container as unknown as Record<string, unknown>, options)
    this.logger_ = container.logger
    this.client_ =
      client ??
      new OnvoClient({ secretKey: options.secretKey, apiUrl: options.apiUrl })
  }

  /** Reads the ONVO intent id out of whatever Medusa handed back to us. */
  #intentId(data: Record<string, unknown> | undefined): string {
    const id = data?.id
    if (typeof id !== "string" || !id) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Sesión de pago sin id de intent de ONVO.",
      )
    }
    return id
  }

  async initiatePayment(
    input: InitiatePaymentInput,
  ): Promise<InitiatePaymentOutput> {
    const amountMinor = toMinorUnits(Number(input.amount))
    const intent = await this.client_.createIntent({
      amountMinor,
      currency: input.currency_code,
      metadata: {
        // Lets the webhook resolve back to the Medusa session without a lookup.
        session_id: input.data?.session_id ?? null,
        customer_id: input.context?.customer?.id ?? null,
      },
    })
    this.logger_.info(
      `onvo: intent ${intent.id} creado (${amountMinor} minor ${input.currency_code})`,
    )
    return {
      id: intent.id,
      status: toSessionStatus(intent.status),
      data: intentToData(intent),
    }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const id = this.#intentId(input.data)
    const amountMinor = toMinorUnits(Number(input.amount))
    const intent = await this.client_.updateIntent(id, { amountMinor })
    return { status: toSessionStatus(intent.status), data: intentToData(intent) }
  }

  /**
   * Asynchronous by design: a SINPE transfer is completed outside the browser,
   * so this reports `pending_authorization` and Medusa calls it again (or the
   * webhook does) until ONVO reports the money arrived.
   */
  async authorizePayment(
    input: AuthorizePaymentInput,
  ): Promise<AuthorizePaymentOutput> {
    const id = this.#intentId(input.data)
    const intent = await this.client_.retrieveIntent(id)
    return { status: toSessionStatus(intent.status), data: intentToData(intent) }
  }

  /**
   * ONVO intents auto-capture: manual capture is card-only and unavailable for
   * SINPE (ADR-0003), so there is no capture call to make for the flow we
   * actually run. This confirms the money is really in before Medusa records a
   * capture, and only calls ONVO's capture endpoint for a card intent that is
   * genuinely sitting in `requires_capture`.
   */
  async capturePayment(
    input: CapturePaymentInput,
  ): Promise<CapturePaymentOutput> {
    const id = this.#intentId(input.data)
    let intent = await this.client_.retrieveIntent(id)

    if (intent.status === "requires_capture") {
      intent = await this.client_.captureIntent(id)
    }
    if (intent.status !== "succeeded") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `No se puede capturar el intent ${id}: estado ${intent.status}.`,
      )
    }
    return { data: intentToData(intent) }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const id = this.#intentId(input.data)
    const amountMinor = toMinorUnits(Number(input.amount))
    if (amountMinor <= 0) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Monto de reembolso inválido: ${input.amount}.`,
      )
    }
    const refund = await this.client_.refundIntent(id, amountMinor)
    this.logger_.info(
      `onvo: reembolso ${refund.id} por ${amountMinor} minor sobre intent ${id}`,
    )
    // Keep the intent id as the payment's reference — refunds are additive
    // events against it, and a later refund must still find it here.
    return {
      data: {
        ...(input.data ?? {}),
        id,
        last_refund_id: refund.id,
        last_refund_amount: refund.amount,
      },
    }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    const id = this.#intentId(input.data)
    const intent = await this.client_.retrieveIntent(id)
    // Cancelling a settled intent is a refund, not a cancel — refuse rather
    // than silently no-op and leave Medusa thinking the money went back.
    if (intent.status === "succeeded") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `El intent ${id} ya fue pagado; usá un reembolso en vez de cancelar.`,
      )
    }
    if (intent.status === "canceled") {
      return { data: intentToData(intent) }
    }
    const canceled = await this.client_.cancelIntent(id)
    return { data: intentToData(canceled) }
  }

  /** ONVO has no "delete intent"; cancelling is the closest real action. */
  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return this.cancelPayment(input)
  }

  async getPaymentStatus(
    input: GetPaymentStatusInput,
  ): Promise<GetPaymentStatusOutput> {
    const id = this.#intentId(input.data)
    const intent = await this.client_.retrieveIntent(id)
    return { status: toSessionStatus(intent.status), data: intentToData(intent) }
  }

  async retrievePayment(
    input: RetrievePaymentInput,
  ): Promise<RetrievePaymentOutput> {
    const id = this.#intentId(input.data)
    const intent = await this.client_.retrieveIntent(id)
    return { data: intentToData(intent) }
  }

  /**
   * Maps an ONVO webhook event to a Medusa payment action. Verification of the
   * shared secret is NOT done here — it happens at the route (ADR-0003:
   * X-Webhook-Secret, constant-time compare), which is the single entry point
   * registered in the ONVO dashboard.
   */
  async getWebhookActionAndData(
    payload: ProviderWebhookPayload["payload"],
  ): Promise<WebhookActionResult> {
    const body = payload.data as
      | { type?: string; data?: Record<string, unknown> }
      | undefined
    const type = body?.type
    const intent = body?.data ?? {}
    const sessionId = (intent.metadata as Record<string, unknown> | undefined)
      ?.session_id
    const amount = new BigNumber(Number(intent.amount ?? 0))

    if (typeof sessionId !== "string" || !sessionId) {
      // Nothing to attach the event to — acknowledged, but never guessed at.
      return {
        action: PaymentActions.NOT_SUPPORTED,
        data: { session_id: "", amount: new BigNumber(0) },
      }
    }

    switch (type) {
      case "payment-intent.succeeded":
      case "checkout-session.succeeded":
        return {
          action: PaymentActions.SUCCESSFUL,
          data: { session_id: sessionId, amount },
        }
      case "payment-intent.failed":
        return {
          action: PaymentActions.FAILED,
          data: { session_id: sessionId, amount },
        }
      case "payment-intent.deferred":
        // SINPE awaiting external confirmation — still not money in hand.
        return {
          action: PaymentActions.PENDING,
          data: { session_id: sessionId, amount },
        }
      default:
        return {
          action: PaymentActions.NOT_SUPPORTED,
          data: { session_id: sessionId, amount },
        }
    }
  }
}

export default OnvoPaymentProviderService
