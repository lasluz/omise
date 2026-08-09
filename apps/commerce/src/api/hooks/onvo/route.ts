import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { IPaymentModuleService } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { timingSafeEqual } from "node:crypto"
import { processPaymentWorkflow } from "@medusajs/medusa/core-flows"
import { ONVO_MODULE } from "../../../modules/onvo"
import type { OnvoModuleService } from "../../../modules/onvo/service"
import { setPaymentState } from "../../../utils/pablo-order-flow"

/**
 * ONVO webhook — THE source of truth for payment state (never the browser).
 * Security notes, honest about provider limits (ADR-0003): ONVO verifies via
 * a shared secret in X-Webhook-Secret (no HMAC signature). We compare in
 * constant time and require the secret to be configured; without it every
 * delivery is rejected.
 *
 * Idempotency: one onvo_event row per (type, intent). The row is INSERTED
 * BEFORE any side effect and the database's unique index on `event_key` is
 * what decides the winner — a losing concurrent delivery gets a unique
 * violation and stops there. Checking first and inserting after would let two
 * simultaneous deliveries both read "not seen" and both charge ahead; ONVO
 * retries deliveries and its documentation requires idempotent processing, so
 * that race is a real double-capture, not a theoretical one.
 *
 * The claim is released again if processing throws, so a failed delivery can
 * still be retried rather than being permanently swallowed as "already seen".
 *
 * This stays the single URL registered in the ONVO dashboard, and additionally
 * hands the event to the native payment provider (ADR-0006) so Medusa's own
 * `payment` records move too — without that, `order.payment_status` reads
 * `not_paid` no matter how much money arrived.
 */

/** Provider id Medusa derives from medusa-config (`pp_<identifier>_<id>`). */
const ONVO_PROVIDER_ID = "pp_onvo_onvo"

type OnvoWebhookBody = {
  type?: string
  data?: { id?: string; status?: string; amount?: number }
}

function secretMatches(header: string | undefined, secret: string): boolean {
  if (!header) return false
  const a = Buffer.from(header)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * A Postgres unique violation (23505), however the ORM wrapped it. This is the
 * signal that another delivery of the same event won the race — not an error
 * worth surfacing.
 */
function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; message?: string; cause?: { code?: string } }
  if (err?.code === "23505" || err?.cause?.code === "23505") return true
  const message = String(err?.message ?? "")
  return /duplicate key|unique constraint|already exists/i.test(message)
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const secret = process.env.ONVO_WEBHOOK_SECRET
  if (!secret) {
    logger.error("onvo-webhook: ONVO_WEBHOOK_SECRET no configurado — evento rechazado")
    res.status(503).json({ message: "webhook no configurado" })
    return
  }
  const header = req.headers["x-webhook-secret"] as string | undefined
  if (!secretMatches(header, secret)) {
    logger.warn("onvo-webhook: secreto inválido — evento rechazado")
    res.status(401).json({ message: "no autorizado" })
    return
  }

  const body = (req.body ?? {}) as OnvoWebhookBody
  const type = body.type ?? "unknown"
  const intentId = body.data?.id ?? null
  const onvo = req.scope.resolve<OnvoModuleService>(ONVO_MODULE)

  // Claim the event before doing anything: the unique index on event_key is
  // the lock. Losing this insert means another delivery is already handling it.
  const eventKey = `${type}:${intentId ?? "none"}`
  let claim: { id: string }
  try {
    const created = await onvo.createOnvoEvents({
      event_key: eventKey,
      type,
      payment_intent_id: intentId,
      order_id: null,
    })
    claim = (Array.isArray(created) ? created[0] : created) as { id: string }
  } catch (e) {
    if (isUniqueViolation(e)) {
      logger.info(`onvo-webhook: duplicado ignorado (${eventKey})`)
      res.json({ received: true, duplicate: true })
      return
    }
    throw e
  }

  try {
    await handleEvent(req, res, { onvo, logger, body, type, intentId, eventKey, claim })
  } catch (e) {
    // Release the claim so ONVO's retry is not swallowed as "already seen".
    await onvo.deleteOnvoEvents([claim.id]).catch(() => {
      logger.error(
        `onvo-webhook: no se pudo liberar el registro ${eventKey} — ` +
          `un reintento de ONVO se ignorará como duplicado`,
      )
    })
    throw e
  }
}

type HandleContext = {
  onvo: OnvoModuleService
  logger: { info: (m: string) => void; warn: (m: string) => void; error: (m: string) => void }
  body: OnvoWebhookBody
  type: string
  intentId: string | null
  eventKey: string
  claim: { id: string }
}

/** The actual side effects, run under a claim that is released if this throws. */
async function handleEvent(
  req: MedusaRequest,
  res: MedusaResponse,
  { onvo, logger, body, type, intentId, claim }: HandleContext,
): Promise<void> {
  let orderId: string | null = null
  if (intentId && (type === "payment-intent.succeeded" || type === "payment-intent.failed" || type === "payment-intent.deferred")) {
    const payments = await onvo.listOnvoPayments({ payment_intent_id: intentId })
    const payment = payments[0]
    if (!payment) {
      logger.warn(`onvo-webhook: intent ${intentId} sin pedido asociado — registrado sin efecto`)
    } else {
      orderId = payment.order_id

      // Amount check before any state change: an intent paid short must never
      // read as PAID. ONVO sends minor units, which is what we stored.
      const reported = body.data?.amount
      const expected = Number(payment.amount_minor)
      if (type === "payment-intent.succeeded" && Number.isFinite(reported) && Number(reported) !== expected) {
        logger.error(
          `onvo-webhook: MONTO NO COINCIDE en intent ${intentId} — ` +
            `esperado ${expected}, recibido ${reported}. Pedido ${payment.order_id} NO se marca PAID.`,
        )
        await onvo.updateOnvoPayments({ id: payment.id, status: "amount_mismatch", last_event_type: type })
        await onvo.updateOnvoEvents({ id: claim.id, order_id: orderId })
        // 200 and the claim is KEPT: retrying will not change a mismatch — it
        // needs a human, and re-running this on every retry helps nobody.
        res.json({ received: true, amount_mismatch: true })
        return
      }

      if (type === "payment-intent.succeeded") {
        await onvo.updateOnvoPayments({ id: payment.id, status: "paid", last_event_type: type })
        await setPaymentState(req.scope, payment.order_id, "PAID")
        logger.info(`onvo-webhook: pedido ${payment.order_id} PAID (intent ${intentId})`)
      } else if (type === "payment-intent.failed") {
        // Recoverable: the order stays APPROVED; payment can be retried.
        await onvo.updateOnvoPayments({ id: payment.id, status: "failed", last_event_type: type })
        await setPaymentState(req.scope, payment.order_id, "FAILED")
        logger.info(`onvo-webhook: pedido ${payment.order_id} pago FALLIDO (recuperable)`)
      } else {
        // deferred: SINPE waiting external confirmation — still pending.
        await onvo.updateOnvoPayments({ id: payment.id, last_event_type: type })
        await setPaymentState(req.scope, payment.order_id, "PAYMENT_PENDING")
      }
    }
  }

  const processed = await processInMedusaPayments(req, body, logger)

  // Backfill the order the claim turned out to belong to.
  if (orderId) {
    await onvo.updateOnvoEvents({ id: claim.id, order_id: orderId })
  }
  res.json({ received: true, ...(processed ? { medusa_action: processed } : {}) })
}

/**
 * Hands the event to the ONVO payment provider so Medusa's own payment records
 * follow (ADR-0006). Best-effort by design: the provider only registers when
 * ONVO_SECRET_KEY is set, and a webhook that ONVO already accepted must not
 * be failed just because Medusa's side could not be updated — the metadata
 * state above has already recorded the truth, and the error is logged loudly.
 */
async function processInMedusaPayments(
  req: MedusaRequest,
  body: OnvoWebhookBody,
  logger: { info: (m: string) => void; warn: (m: string) => void; error: (m: string) => void },
): Promise<string | undefined> {
  let paymentModule: IPaymentModuleService
  try {
    paymentModule = req.scope.resolve(Modules.PAYMENT)
  } catch {
    return undefined // payment module not registered (no keys) — nothing to do
  }

  try {
    const result = await paymentModule.getWebhookActionAndData({
      provider: ONVO_PROVIDER_ID,
      payload: {
        data: body as unknown as Record<string, unknown>,
        rawData: req.rawBody as Buffer,
        headers: req.headers,
      },
    })
    if (!result || result.action === "not_supported") {
      return undefined
    }
    await processPaymentWorkflow(req.scope).run({ input: result as never })
    logger.info(`onvo-webhook: Medusa procesó el pago (acción ${result.action})`)
    return result.action
  } catch (e) {
    logger.error(
      `onvo-webhook: no se pudo reflejar el pago en Medusa — ` +
        `el estado del pedido SÍ se actualizó: ${(e as Error).message}`,
    )
    return undefined
  }
}
