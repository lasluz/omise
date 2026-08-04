import {
  defineMiddlewares,
  type AuthenticatedMedusaRequest,
  type MedusaNextFunction,
  type MedusaRequest,
  type MedusaResponse,
} from "@medusajs/framework/http"
import { container as globalContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { diffAndRecord, enqueueCapture, snapshotPrices } from "../utils/price-audit"
import { assertSingleTierMembership } from "../utils/tier-group-guard"

/**
 * Two admin-boundary concerns (see utils for the why):
 * 1. Price-audit capture — snapshot before the handler, diff after the
 *    response finishes, append PriceChange rows. Applies to native-Admin
 *    edits too. Capture is fire-and-forget: an audit failure must never
 *    break a price update (it logs instead).
 * 2. Single-tier-group guard — reject assignments that would put a customer
 *    in two pricing tiers at once.
 */

function capturePriceChanges(
  scopeFromReq: (req: MedusaRequest) => { productId?: string; priceListId?: string },
) {
  return async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
    const scope = scopeFromReq(req)
    let before: Awaited<ReturnType<typeof snapshotPrices>> | undefined
    try {
      // Global container, NOT req.scope: the after-capture runs once the
      // response finished, when the request scope's transaction context is
      // already closed ("Transaction query already complete").
      before = await enqueueCapture(() => snapshotPrices(globalContainer, scope))
    } catch (e) {
      logger.error(`price-audit: before-snapshot failed: ${(e as Error).message}`)
    }

    res.on("finish", () => {
      if (!before || res.statusCode >= 400) return
      const changedBy =
        (req as AuthenticatedMedusaRequest).auth_context?.actor_id ?? null
      enqueueCapture(async () => {
        const after = await snapshotPrices(globalContainer, scope)
        return diffAndRecord(globalContainer, before!, after, {
          changedBy,
          source: "admin-api",
        })
      }).catch((e) =>
        logger.error(`price-audit: after-diff failed: ${(e as Error).message}`),
      )
    })
    next()
  }
}

async function guardTierGroupsOnGroupRoute(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
) {
  // POST /admin/customer-groups/:id/customers { add: customerIds, remove: [...] }
  const groupId = req.params.id!
  const body = (req.body ?? {}) as { add?: string[]; remove?: string[] }
  const removed = new Map<string, Set<string>>()
  for (const customerId of body.remove ?? []) {
    removed.set(customerId, new Set([groupId]))
  }
  await assertSingleTierMembership(
    req.scope,
    (body.add ?? []).map((customerId) => ({ customerId, groupId })),
    removed,
  )
  next()
}

async function guardTierGroupsOnCustomerRoute(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
) {
  // POST /admin/customers/:id/customer-groups { add: groupIds, remove: [...] }
  const customerId = req.params.id!
  const body = (req.body ?? {}) as { add?: string[]; remove?: string[] }
  const removed = new Map<string, Set<string>>([
    [customerId, new Set(body.remove ?? [])],
  ])
  await assertSingleTierMembership(
    req.scope,
    (body.add ?? []).map((groupId) => ({ customerId, groupId })),
    removed,
  )
  next()
}

export default defineMiddlewares({
  routes: [
    {
      matcher: "/admin/price-lists/:id/prices/batch",
      method: ["POST"],
      middlewares: [
        capturePriceChanges((req) => ({ priceListId: req.params.id })),
      ],
    },
    {
      matcher: "/admin/price-lists/:id",
      method: ["POST", "DELETE"],
      middlewares: [
        capturePriceChanges((req) => ({ priceListId: req.params.id })),
      ],
    },
    {
      // Base (HOUSEHOLD) prices ride product/variant updates.
      matcher: "/admin/products/:id",
      method: ["POST"],
      middlewares: [capturePriceChanges((req) => ({ productId: req.params.id }))],
    },
    {
      matcher: "/admin/products/:id/variants*",
      method: ["POST", "DELETE"],
      middlewares: [capturePriceChanges((req) => ({ productId: req.params.id }))],
    },
    {
      matcher: "/admin/customer-groups/:id/customers",
      method: ["POST"],
      middlewares: [guardTierGroupsOnGroupRoute],
    },
    {
      matcher: "/admin/customers/:id/customer-groups",
      method: ["POST"],
      middlewares: [guardTierGroupsOnCustomerRoute],
    },
  ],
})
