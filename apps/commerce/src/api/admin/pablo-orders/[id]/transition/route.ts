import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"
import { setPaymentState, transitionOrder } from "../../../../../utils/pablo-order-flow"
import {
  isAllowedProvince,
  OPERATIONAL_STATUSES,
} from "../../../../../utils/pablo-config"
import { createOnvoPaymentForOrder, isOnvoConfigured } from "../../../../../utils/onvo-client"

/**
 * Server-side transition endpoint (Pablo flow, ADR-0003). All guards live
 * here (valid transition map, reason requirements, province coverage on
 * approval) — never in hidden buttons.
 */

const Body = z
  .object({
    to: z.enum(OPERATIONAL_STATUSES),
    reason: z.string().max(500).optional(),
  })
  .strict()

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const parsed = Body.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ message: "Cuerpo inválido: se espera { to, reason? }." })
    return
  }
  const orderId = req.params.id!
  const { to, reason } = parsed.data

  // Approving requires the order to be inside the covered provinces — a
  // manually-created or legacy order outside coverage cannot be approved.
  if (to === "APPROVED") {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "shipping_address.province"],
      filters: { id: orderId },
    })
    const province = (
      data[0] as unknown as { shipping_address?: { province?: string | null } | null }
    )?.shipping_address?.province
    if (!isAllowedProvince(province)) {
      res.status(400).json({
        message:
          "No se puede aprobar: la dirección está fuera de las provincias con cobertura " +
          "(San José, Alajuela, Cartago, Heredia).",
      })
      return
    }
  }

  try {
    const result = await transitionOrder(req.scope, orderId, to, {
      actorId: req.auth_context?.actor_id ?? null,
      source: "admin-api",
      reason: reason ?? null,
    })

    // ADR-0003 option B: approval opens the payment. With ONVO configured we
    // create the intent now; without credentials (adapter disabled) the
    // approval still succeeds and payment is coordinated manually.
    let onvoIntentId: string | undefined
    if (to === "APPROVED") {
      const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order",
        fields: ["id", "total", "currency_code"],
        filters: { id: orderId },
      })
      const order = data[0]!
      onvoIntentId = await createOnvoPaymentForOrder(req.scope, {
        id: order.id,
        total: Number(order.total),
        currency_code: order.currency_code,
      })
      if (onvoIntentId) {
        await setPaymentState(req.scope, orderId, "PAYMENT_PENDING")
      }
    }

    res.json({
      order_id: orderId,
      ...result,
      ...(to === "APPROVED"
        ? { onvo_payment_intent_id: onvoIntentId ?? null, onvo_enabled: isOnvoConfigured() }
        : {}),
    })
  } catch (e) {
    if (e instanceof MedusaError) {
      const status =
        e.type === MedusaError.Types.NOT_FOUND
          ? 404
          : e.type === MedusaError.Types.NOT_ALLOWED ||
              e.type === MedusaError.Types.INVALID_DATA
            ? 400
            : 500
      res.status(status).json({ message: e.message })
      return
    }
    throw e
  }
}
