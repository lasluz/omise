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
import { isAllowedProvince, PABLO_CONFIG, PABLO_PROVINCES } from "../utils/pablo-config"

const crcFormat = new Intl.NumberFormat("es-CR", {
  style: "currency",
  currency: "CRC",
  maximumFractionDigits: 0,
})

/**
 * Pablo cart-completion guard (CRC carts only): backend enforcement of the
 * ₡20,000 minimum (PROVISIONAL rule: pre-tax product subtotal — see
 * pablo-config) and of the four covered provinces. The storefront shows the
 * same rules earlier, but the browser is never the enforcement point.
 */
async function guardPabloCartCompletion(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: ["id", "currency_code", "item_subtotal", "shipping_address.province"],
    filters: { id: req.params.id! },
  })
  const cart = data[0] as
    | {
        currency_code: string
        item_subtotal: number
        shipping_address?: { province?: string | null } | null
      }
    | undefined
  if (!cart || cart.currency_code !== PABLO_CONFIG.CURRENCY) {
    next() // not a Pablo (CRC) cart — no client rules apply
    return
  }

  const subtotal = Number(cart.item_subtotal ?? 0)
  if (subtotal < PABLO_CONFIG.MINIMUM_ORDER_CRC) {
    const missing = PABLO_CONFIG.MINIMUM_ORDER_CRC - subtotal
    res.status(400).json({
      code: "below_minimum",
      message:
        `El pedido mínimo es de ${crcFormat.format(PABLO_CONFIG.MINIMUM_ORDER_CRC)}. ` +
        `Te faltan ${crcFormat.format(missing)} para continuar.`,
      missing_amount: missing,
    })
    return
  }

  const province = cart.shipping_address?.province
  if (!isAllowedProvince(province)) {
    res.status(400).json({
      code: "province_not_covered",
      message:
        "Por ahora solo entregamos en San José, Alajuela, Cartago y Heredia.",
      allowed_provinces: PABLO_PROVINCES,
    })
    return
  }
  next()
}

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
      matcher: "/store/carts/:id/complete",
      method: ["POST"],
      middlewares: [guardPabloCartCompletion],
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
