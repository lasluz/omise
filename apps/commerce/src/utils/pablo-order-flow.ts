import type { MedusaContainer } from "@medusajs/framework"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import {
  OPERATIONAL_STATUSES,
  REASON_REQUIRED,
  VALID_TRANSITIONS,
  type OperationalStatus,
  type PabloPaymentState,
} from "./pablo-config"
import { ORDER_STATUS_HISTORY_MODULE } from "../modules/order-status-history"
import type { OrderStatusHistoryModuleService } from "../modules/order-status-history/service"

/**
 * Operational state machine for Pablo orders (ADR-0003). All transitions go
 * through here: guards are server-side, every transition writes a history
 * row (KPI raw material), and current state lives in order.metadata.
 * Read-modify-write only from sequential contexts (subscriber / admin route).
 */

export async function readOrderFlowState(
  container: MedusaContainer,
  orderId: string,
): Promise<{
  order: { id: string; metadata: Record<string, unknown> | null }
  status: OperationalStatus | undefined
}> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "metadata"],
    filters: { id: orderId },
  })
  const order = data[0] as
    | { id: string; metadata: Record<string, unknown> | null }
    | undefined
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Pedido ${orderId} no existe.`)
  }
  const raw = order.metadata?.operational_status
  const status = OPERATIONAL_STATUSES.includes(raw as OperationalStatus)
    ? (raw as OperationalStatus)
    : undefined
  return { order, status }
}

export async function initializeOrderFlow(
  container: MedusaContainer,
  orderId: string,
  opts: { source: string },
): Promise<void> {
  const { order, status } = await readOrderFlowState(container, orderId)
  if (status) return // already initialized — idempotent
  const orderService = container.resolve(Modules.ORDER)
  await orderService.updateOrders([
    {
      id: order.id,
      metadata: {
        ...(order.metadata ?? {}),
        operational_status: "PENDING_REVIEW" satisfies OperationalStatus,
        payment_state: "NOT_STARTED" satisfies PabloPaymentState,
      },
    },
  ])
  const history = container.resolve<OrderStatusHistoryModuleService>(
    ORDER_STATUS_HISTORY_MODULE,
  )
  await history.createOrderStatusChanges({
    order_id: order.id,
    from_status: null,
    to_status: "PENDING_REVIEW",
    actor_id: null,
    source: opts.source,
    reason: null,
  })
}

export async function transitionOrder(
  container: MedusaContainer,
  orderId: string,
  to: OperationalStatus,
  opts: { actorId: string | null; source: string; reason?: string | null },
): Promise<{ from: OperationalStatus; to: OperationalStatus }> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const { order, status } = await readOrderFlowState(container, orderId)

  if (!status) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Este pedido no participa del flujo operativo (no fue inicializado).",
    )
  }
  if (!VALID_TRANSITIONS[status].includes(to)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Transición inválida: ${status} → ${to}. Permitidas desde ${status}: ` +
        `${VALID_TRANSITIONS[status].join(", ") || "ninguna (estado terminal)"}.`,
    )
  }
  if (REASON_REQUIRED.has(to) && !opts.reason?.trim()) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `La transición a ${to} requiere una razón.`,
    )
  }

  const orderService = container.resolve(Modules.ORDER)
  await orderService.updateOrders([
    {
      id: order.id,
      metadata: { ...(order.metadata ?? {}), operational_status: to },
    },
  ])
  const history = container.resolve<OrderStatusHistoryModuleService>(
    ORDER_STATUS_HISTORY_MODULE,
  )
  await history.createOrderStatusChanges({
    order_id: order.id,
    from_status: status,
    to_status: to,
    actor_id: opts.actorId,
    source: opts.source,
    reason: opts.reason ?? null,
  })
  logger.info(
    `pablo-order-flow: ${order.id} ${status} -> ${to} ` +
      `(actor=${opts.actorId ?? "system"}, source=${opts.source}` +
      `${opts.reason ? `, reason=${opts.reason}` : ""})`,
  )
  return { from: status, to }
}

export async function setPaymentState(
  container: MedusaContainer,
  orderId: string,
  state: PabloPaymentState,
): Promise<void> {
  const { order } = await readOrderFlowState(container, orderId)
  const orderService = container.resolve(Modules.ORDER)
  await orderService.updateOrders([
    { id: order.id, metadata: { ...(order.metadata ?? {}), payment_state: state } },
  ])
}
