import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { ONVO_MODULE } from "../modules/onvo"
import type { OnvoModuleService } from "../modules/onvo/service"

/**
 * ONVO Pay adapter (ADR-0003 option B). EXPLICITLY INCOMPLETE until Pablo's
 * sandbox credentials exist: without ONVO_SECRET_KEY the adapter reports
 * itself disabled and approval falls back to manual payment coordination —
 * it never fakes an integration. Secrets live only in backend env; the
 * account (and its keys) belongs to the client.
 *
 * Amounts: ONVO uses MINOR units (500000 = ₡5,000.00) while Medusa order
 * totals are decimal majors — convert exactly once, here, with rounding
 * asserted (the classic ×100 bug lives at this boundary).
 */

const ONVO_API_URL = process.env.ONVO_API_URL ?? "https://api.onvopay.com/v1"

export function isOnvoConfigured(): boolean {
  return Boolean(process.env.ONVO_SECRET_KEY)
}

export function toMinorUnits(majorAmount: number): number {
  const minor = Math.round(majorAmount * 100)
  if (Math.abs(minor - majorAmount * 100) > 1e-6) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Monto no convertible a unidades menores sin pérdida: ${majorAmount}`,
    )
  }
  return minor
}

/**
 * Creates the ONVO payment intent for an APPROVED order and records the
 * mapping. Returns the intent id, or undefined when the adapter is disabled.
 */
export async function createOnvoPaymentForOrder(
  container: MedusaContainer,
  order: { id: string; total: number; currency_code: string },
): Promise<string | undefined> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!isOnvoConfigured()) {
    logger.warn(
      `onvo: sin ONVO_SECRET_KEY — pedido ${order.id} aprobado sin intent; ` +
        `el pago se coordina manualmente (adaptador deshabilitado).`,
    )
    return undefined
  }

  const amountMinor = toMinorUnits(Number(order.total))
  const res = await fetch(`${ONVO_API_URL}/payment-intents`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.ONVO_SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: amountMinor,
      currency: order.currency_code.toUpperCase(),
      metadata: { order_id: order.id },
    }),
  })
  if (!res.ok) {
    const body = await res.text()
    logger.error(`onvo: create intent FAILED for ${order.id}: ${res.status} ${body.slice(0, 200)}`)
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "No se pudo iniciar el cobro con ONVO — el pedido queda aprobado; reintente el cobro.",
    )
  }
  const intent = (await res.json()) as { id: string }

  const onvo = container.resolve<OnvoModuleService>(ONVO_MODULE)
  await onvo.createOnvoPayments({
    order_id: order.id,
    payment_intent_id: intent.id,
    amount_minor: amountMinor,
    currency_code: order.currency_code,
    status: "pending",
  })
  logger.info(`onvo: intent ${intent.id} creado para pedido ${order.id} (${amountMinor} minor)`)
  return intent.id
}
