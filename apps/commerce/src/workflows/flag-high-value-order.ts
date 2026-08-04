import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * Spike proof 11: a custom order-state extension via a workflow, no core
 * patches. Orders at/above the review threshold get
 * `metadata.review_status = "pending_review"` so staff review high-value /
 * fraud-prone orders (the jewelry posture from the playbook) before
 * fulfillment. Runs from the order.placed subscriber.
 *
 * Thresholds are business defaults PER CURRENCY (major units) — a flat
 * number was currency-blind and flagged ₡2,600 (~$5) produce orders as
 * "high value". Unknown currencies are skipped, never guessed. Becomes
 * per-client configuration when the boutique vertical lands.
 */
export const HIGH_VALUE_REVIEW_THRESHOLDS: Record<string, number> = {
  usd: 1_000,
  eur: 1_000,
  crc: 500_000,
}
/** Kept for existing tests/callers: the USD threshold. */
export const HIGH_VALUE_REVIEW_THRESHOLD = HIGH_VALUE_REVIEW_THRESHOLDS.usd!

type FlagInput = { orderId: string }
type FlagResult = { flagged: boolean; total: number | null }
type CompensationData = {
  orderId: string
  previousMetadata: Record<string, unknown> | null
}

const flagHighValueOrderStep = createStep(
  "flag-high-value-order",
  async ({ orderId }: FlagInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "total", "currency_code", "metadata"],
      filters: { id: orderId },
    })
    const order = data[0] as
      | {
          id: string
          total: number
          currency_code: string
          metadata: Record<string, unknown> | null
        }
      | undefined
    if (!order) {
      logger.warn(`flag-high-value-order: order ${orderId} not found`)
      return new StepResponse<FlagResult, CompensationData | null>(
        { flagged: false, total: null },
        null,
      )
    }

    const threshold = HIGH_VALUE_REVIEW_THRESHOLDS[order.currency_code]
    const total = Number(order.total)
    if (threshold === undefined) {
      logger.warn(
        `flag-high-value-order: no threshold configured for currency ` +
          `"${order.currency_code}" — skipping order ${order.id}`,
      )
      return new StepResponse<FlagResult, CompensationData | null>(
        { flagged: false, total },
        null,
      )
    }
    if (total < threshold) {
      return new StepResponse<FlagResult, CompensationData | null>(
        { flagged: false, total },
        null,
      )
    }

    const orderService = container.resolve(Modules.ORDER)
    await orderService.updateOrders([
      {
        id: order.id,
        metadata: { ...(order.metadata ?? {}), review_status: "pending_review" },
      },
    ])
    logger.info(
      `order-review: flagged ${order.id} for manual review ` +
        `(total ${total} ${order.currency_code} >= ${threshold})`,
    )
    return new StepResponse<FlagResult, CompensationData | null>(
      { flagged: true, total },
      { orderId: order.id, previousMetadata: order.metadata },
    )
  },
  // Compensation: if a later workflow step ever fails, restore the metadata.
  async (data, { container }) => {
    if (!data) return
    const orderService = container.resolve(Modules.ORDER)
    await orderService.updateOrders([
      { id: data.orderId, metadata: data.previousMetadata ?? {} },
    ])
  },
)

export const flagHighValueOrderWorkflow = createWorkflow(
  "flag-high-value-order",
  (input: FlagInput) => {
    const result = flagHighValueOrderStep(input)
    return new WorkflowResponse(result)
  },
)
