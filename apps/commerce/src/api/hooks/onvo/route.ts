import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { timingSafeEqual } from "node:crypto"
import { ONVO_MODULE } from "../../../modules/onvo"
import type { OnvoModuleService } from "../../../modules/onvo/service"
import { setPaymentState } from "../../../utils/pablo-order-flow"

/**
 * ONVO webhook — THE source of truth for payment state (never the browser).
 * Security notes, honest about provider limits (ADR-0003): ONVO verifies via
 * a shared secret in X-Webhook-Secret (no HMAC signature). We compare in
 * constant time and require the secret to be configured; without it every
 * delivery is rejected. Idempotency: one onvo_event row per (type, intent) —
 * duplicates and out-of-order deliveries are acknowledged with 200 but cause
 * zero side effects.
 */

type OnvoWebhookBody = {
  type?: string
  data?: { id?: string; status?: string }
}

function secretMatches(header: string | undefined, secret: string): boolean {
  if (!header) return false
  const a = Buffer.from(header)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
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

  // Idempotency ledger first: repeated (type, intent) → acknowledged no-op.
  const eventKey = `${type}:${intentId ?? "none"}`
  const seen = await onvo.listOnvoEvents({ event_key: eventKey })
  if (seen.length > 0) {
    logger.info(`onvo-webhook: duplicado ignorado (${eventKey})`)
    res.json({ received: true, duplicate: true })
    return
  }

  let orderId: string | null = null
  if (intentId && (type === "payment-intent.succeeded" || type === "payment-intent.failed" || type === "payment-intent.deferred")) {
    const payments = await onvo.listOnvoPayments({ payment_intent_id: intentId })
    const payment = payments[0]
    if (!payment) {
      logger.warn(`onvo-webhook: intent ${intentId} sin pedido asociado — registrado sin efecto`)
    } else {
      orderId = payment.order_id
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

  await onvo.createOnvoEvents({
    event_key: eventKey,
    type,
    payment_intent_id: intentId,
    order_id: orderId,
  })
  res.json({ received: true })
}
