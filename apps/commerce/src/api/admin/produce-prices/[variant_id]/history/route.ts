import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { PRICE_HISTORY_MODULE } from "../../../../../modules/price-history"
import type { PriceHistoryModuleService } from "../../../../../modules/price-history/service"

/** Price-change history of one variant, newest first, with admin emails. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const variantId = req.params.variant_id!
  const priceHistory =
    req.scope.resolve<PriceHistoryModuleService>(PRICE_HISTORY_MODULE)
  const changes = await priceHistory.listPriceChanges(
    { variant_id: variantId },
    { order: { created_at: "DESC" }, take: 200 },
  )

  const userIds = [...new Set(changes.map((c) => c.changed_by).filter(Boolean))] as string[]
  const emailById = new Map<string, string>()
  if (userIds.length > 0) {
    const userModule = req.scope.resolve(Modules.USER)
    const users = await userModule.listUsers({ id: userIds })
    for (const user of users) emailById.set(user.id, user.email)
  }

  res.json({
    changes: changes.map((c) => ({
      id: c.id,
      tier: c.tier,
      previous_amount: c.previous_amount === null ? null : Number(c.previous_amount),
      new_amount: c.new_amount === null ? null : Number(c.new_amount),
      currency_code: c.currency_code,
      changed_by: c.changed_by ? (emailById.get(c.changed_by) ?? c.changed_by) : null,
      source: c.source,
      created_at: c.created_at,
    })),
  })
}
