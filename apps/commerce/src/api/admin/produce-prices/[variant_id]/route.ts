import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "zod"
import { updateProducePricesWorkflow } from "../../../../workflows/update-produce-prices"
import {
  getVariantPricingState,
  listProducePriceRows,
  PRODUCE_CURRENCY,
} from "../../../../utils/produce-prices"
import { PRICE_HISTORY_MODULE } from "../../../../modules/price-history"
import type { PriceHistoryModuleService } from "../../../../modules/price-history/service"

/**
 * Update the three CRC tier prices of one variant in a single atomic
 * operation (composed core workflows — everything rolls back on failure).
 * The browser sends ONLY the variant id in the path and three amounts;
 * price ids, price-list ids, price-set id, and the currency are resolved
 * server-side, so a manipulated request cannot touch another list/currency.
 */

const money = z
  .number()
  .finite()
  .positive()
  .max(50_000_000)
  // epsilon tolerance: n*100 in floating point is not exact (1234.1*100 =
  // 123409.99999…), so a strict equality check rejects valid amounts
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, {
    message: "Máximo dos decimales",
  })

const Body = z
  .object({
    household: money,
    regular: money,
    special: money,
  })
  .strict()

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const startedAt = Date.now()
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const variantId = req.params.variant_id!
  const actor = req.auth_context?.actor_id ?? null

  const parsed = Body.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({
      message:
        "Montos inválidos: use números positivos en colones, máximo dos decimales.",
      issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    })
    return
  }
  const body = parsed.data

  const state = await getVariantPricingState(req.scope, variantId)
  if (!state) {
    res.status(404).json({ message: "La presentación indicada no existe." })
    return
  }
  if (!state.base_crc) {
    res.status(400).json({
      message: "Esta presentación no tiene precio base en colones (CRC) — créelo primero.",
    })
    return
  }
  if (!state.tiers.REGULAR || !state.tiers.SPECIAL) {
    res.status(400).json({
      message:
        "Falta el price list de un tier (REGULAR/SPECIAL). Ejecute el seed o revise Price Lists.",
    })
    return
  }

  // Build the plan server-side (diffs decide history; identical values are no-ops)
  const diffs: {
    tier: "HOUSEHOLD" | "REGULAR" | "SPECIAL"
    price_list_id: string | null
    previous: number | null
    next: number
  }[] = []
  if (state.base_crc.amount !== body.household) {
    diffs.push({
      tier: "HOUSEHOLD",
      price_list_id: null,
      previous: state.base_crc.amount,
      next: body.household,
    })
  }
  const tierPlans: {
    tier: "REGULAR" | "SPECIAL"
    listId: string
    current: { id: string; amount: number } | null
    next: number
  }[] = [
    {
      tier: "REGULAR",
      listId: state.tiers.REGULAR.price_list_id,
      current: state.regular_price,
      next: body.regular,
    },
    {
      tier: "SPECIAL",
      listId: state.tiers.SPECIAL.price_list_id,
      current: state.special_price,
      next: body.special,
    },
  ]
  const list_updates: {
    id: string
    prices: { id: string; amount: number; currency_code: string; variant_id: string }[]
  }[] = []
  const list_creates: {
    id: string
    prices: { amount: number; currency_code: string; variant_id: string }[]
  }[] = []
  for (const plan of tierPlans) {
    if (plan.current && plan.current.amount !== plan.next) {
      list_updates.push({
        id: plan.listId,
        prices: [
          {
            id: plan.current.id,
            amount: plan.next,
            currency_code: PRODUCE_CURRENCY,
            variant_id: variantId,
          },
        ],
      })
      diffs.push({
        tier: plan.tier,
        price_list_id: plan.listId,
        previous: plan.current.amount,
        next: plan.next,
      })
    } else if (!plan.current) {
      list_creates.push({
        id: plan.listId,
        prices: [
          { amount: plan.next, currency_code: PRODUCE_CURRENCY, variant_id: variantId },
        ],
      })
      diffs.push({
        tier: plan.tier,
        price_list_id: plan.listId,
        previous: null,
        next: plan.next,
      })
    }
  }

  if (diffs.length > 0) {
    const basePrices = state.base_prices.map((p) =>
      p.currency_code === PRODUCE_CURRENCY ? { ...p, amount: body.household } : p,
    )
    try {
      await updateProducePricesWorkflow(req.scope).run({
        input: {
          variant_id: variantId,
          base_prices: basePrices,
          list_updates,
          list_creates,
        },
      })
    } catch (e) {
      logger.error(
        `produce-prices: update FAILED for ${variantId} by ${actor}: ${(e as Error).message}`,
      )
      res.status(500).json({
        message:
          "No se pudo guardar. Ningún precio fue modificado (la operación se revierte completa).",
      })
      return
    }

    // History is written AFTER the workflow on purpose: a workflow failure
    // leaves zero rows (all-or-nothing observable result). The inverse edge
    // — prices changed but the audit write fails — must NOT surface as a
    // request error (the change DID persist; a 500 would invite a confusing
    // retry). Log loudly and tell the caller the audit is missing.
    try {
      const priceHistory =
        req.scope.resolve<PriceHistoryModuleService>(PRICE_HISTORY_MODULE)
      await priceHistory.createPriceChanges(
        diffs.map((d) => ({
          variant_id: variantId,
          variant_sku: state.variant.sku,
          tier: d.tier,
          price_list_id: d.price_list_id,
          currency_code: PRODUCE_CURRENCY,
          previous_amount: d.previous,
          new_amount: d.next,
          changed_by: actor,
          source: "admin-api",
        })),
      )
    } catch (e) {
      logger.error(
        `produce-prices: AUDIT WRITE FAILED for ${variantId} (prices DID change): ${(e as Error).message}`,
      )
      const rows = await listProducePriceRows(req.scope)
      res.json({
        row: rows.find((r) => r.variant_id === variantId),
        changed: diffs.length,
        audit_warning:
          "Los precios se guardaron, pero el registro de historial falló. Reporte esto al desarrollador.",
      })
      return
    }
  }

  logger.info(
    `produce-prices: variant=${variantId} tiers=[${diffs.map((d) => d.tier).join(",") || "sin cambios"}] ` +
      `actor=${actor} duration=${Date.now() - startedAt}ms result=ok`,
  )

  // Re-read so the UI shows backend-confirmed values
  const rows = await listProducePriceRows(req.scope)
  const row = rows.find((r) => r.variant_id === variantId)
  res.json({ row, changed: diffs.length })
}
