import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import {
  flagHighValueOrderWorkflow,
  HIGH_VALUE_REVIEW_THRESHOLD,
} from "../../src/workflows/flag-high-value-order"

jest.setTimeout(120_000)

/**
 * Order-review workflow against a real (throwaway) database — the runner
 * boots the full app per suite. Complements the live verification done in
 * the spike (EUR 1210 flagged, EUR 710/30 untouched).
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    const createOrder = async (unitPrice: number) => {
      const orderService = getContainer().resolve(Modules.ORDER)
      return orderService.createOrders({
        currency_code: "usd",
        email: "buyer@example.com",
        items: [{ title: "Solitaire ring", quantity: 1, unit_price: unitPrice }],
      })
    }

    describe("flag-high-value-order workflow", () => {
      it("flags an order at/above the review threshold", async () => {
        const order = await createOrder(HIGH_VALUE_REVIEW_THRESHOLD + 500)

        const { result } = await flagHighValueOrderWorkflow(getContainer()).run({
          input: { orderId: order.id },
        })

        expect(result.flagged).toBe(true)
        const updated = await getContainer()
          .resolve(Modules.ORDER)
          .retrieveOrder(order.id)
        expect(updated.metadata?.review_status).toBe("pending_review")
      })

      it("leaves a below-threshold order untouched", async () => {
        const order = await createOrder(50)

        const { result } = await flagHighValueOrderWorkflow(getContainer()).run({
          input: { orderId: order.id },
        })

        expect(result.flagged).toBe(false)
        const updated = await getContainer()
          .resolve(Modules.ORDER)
          .retrieveOrder(order.id)
        expect(updated.metadata?.review_status).toBeUndefined()
      })

      it("is safe to run twice on the same order", async () => {
        const order = await createOrder(HIGH_VALUE_REVIEW_THRESHOLD * 2)

        await flagHighValueOrderWorkflow(getContainer()).run({
          input: { orderId: order.id },
        })
        const { result } = await flagHighValueOrderWorkflow(getContainer()).run({
          input: { orderId: order.id },
        })

        expect(result.flagged).toBe(true)
        const updated = await getContainer()
          .resolve(Modules.ORDER)
          .retrieveOrder(order.id)
        expect(updated.metadata?.review_status).toBe("pending_review")
      })
    })
  },
})
