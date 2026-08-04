import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  createPriceListPricesWorkflow,
  updatePriceListPricesWorkflow,
  updateProductVariantsWorkflow,
} from "@medusajs/medusa/core-flows"

/**
 * Atomic three-tier price update for one variant (Pablo's price screen).
 * Composes CORE workflows via runAsStep so each carries its own native
 * compensation: if any step fails, the previously-executed steps roll back —
 * no "HOUSEHOLD updated / SPECIAL failed" partial state survives.
 *
 * The ROUTE builds this input entirely server-side (existing price ids,
 * price_set ids, tier price lists) — nothing here trusts the browser.
 * Same-value updates are allowed through (harmless no-ops); the route only
 * writes price_history rows for real diffs.
 */

export interface UpdateProducePricesInput {
  variant_id: string
  /** Full base price set for the variant with the CRC amount replaced —
   * variant updates use replace semantics, so all currencies are passed. */
  base_prices: { id?: string; amount: number; currency_code: string }[]
  /** `id` = the price list id (core workflow DTO shape). */
  list_updates: {
    id: string
    prices: { id: string; amount: number; currency_code: string; variant_id: string }[]
  }[]
  list_creates: {
    id: string
    prices: { amount: number; currency_code: string; variant_id: string }[]
  }[]
}

export const updateProducePricesWorkflow = createWorkflow(
  "update-produce-prices",
  (input: UpdateProducePricesInput) => {
    updateProductVariantsWorkflow.runAsStep({
      input: {
        selector: { id: input.variant_id },
        update: { prices: input.base_prices },
      },
    })
    updatePriceListPricesWorkflow.runAsStep({
      input: { data: input.list_updates },
    })
    createPriceListPricesWorkflow.runAsStep({
      input: { data: input.list_creates },
    })
    return new WorkflowResponse(input.variant_id)
  },
)
