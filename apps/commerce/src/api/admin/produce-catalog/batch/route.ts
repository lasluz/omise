import type {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "zod"

import { PRICE_HISTORY_MODULE } from "../../../../modules/price-history"
import type { PriceHistoryModuleService } from "../../../../modules/price-history/service"
import { UNITS_OF_SALE } from "../../../../utils/cabys-catalog"
import { MAX_CENTIMOS, toMedusaAmount } from "../../../../utils/money"
import {
  countCatalog,
  listProductAdminRows,
  PRODUCE_CURRENCY,
} from "../../../../utils/produce-catalog-rows"
import { buildBatchPlan } from "../../../../utils/produce-catalog-write"
import { saveProduceCatalogBatchWorkflow } from "../../../../workflows/save-produce-catalog-batch"

/**
 * One Guardar for a whole screenful of edits.
 *
 * The owner changes prices and units across many rows and saves once, so this
 * is deliberately NOT one request per cell: it is a single atomic workflow
 * over both stores involved. Either the whole batch lands or none of it does,
 * because a partial save would leave him re-reading rows to work out which
 * ones took.
 *
 * Amounts arrive as **integer céntimos** and are validated as integers here.
 * The conversion to Medusa's decimal colones happens once, inside the plan
 * builder, at the persistence edge.
 */

/** Céntimos. Integer by construction — a float here is a caller bug. */
const centimos = z
  .number()
  .int("El monto debe venir en céntimos enteros")
  .nonnegative()
  .max(MAX_CENTIMOS)

const Body = z
  .object({
    changes: z
      .array(
        z
          .object({
            variant_id: z.string().min(1),
            prices: z
              .object({
                HOUSEHOLD: centimos.optional(),
                REGULAR: centimos.optional(),
                SPECIAL: centimos.optional(),
              })
              .strict()
              .optional(),
            unit_of_sale: z.enum(UNITS_OF_SALE).optional(),
          })
          .strict()
          .refine(
            (change) =>
              change.unit_of_sale !== undefined ||
              (change.prices && Object.keys(change.prices).length > 0),
            { message: "Cada fila debe traer al menos un cambio" },
          ),
      )
      .min(1, "No hay cambios que guardar")
      .max(500),
  })
  .strict()

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const startedAt = Date.now()
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const actor = req.auth_context?.actor_id ?? null

  const parsed = Body.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({
      message: "Cambios inválidos: los precios van en céntimos enteros.",
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    })
    return
  }

  let plan
  try {
    plan = await buildBatchPlan(req.scope, parsed.data.changes)
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
    return
  }

  if (plan.rejected.length > 0) {
    // Nothing is written when any row is unwritable. The owner saves a
    // screenful at once; applying "most of it" and reporting the rest would
    // leave him diffing the table against his own memory.
    res.status(400).json({
      message: "No se guardó nada: hay filas que no se pueden escribir.",
      rejected: plan.rejected,
    })
    return
  }

  const hasWork =
    plan.input.variant_prices.length > 0 ||
    plan.input.list_updates.length > 0 ||
    plan.input.list_creates.length > 0 ||
    plan.input.units.length > 0

  if (hasWork) {
    try {
      await saveProduceCatalogBatchWorkflow(req.scope).run({ input: plan.input })
    } catch (e) {
      logger.error(
        `produce-catalog: batch FAILED (${plan.diffs.length} price diffs, ` +
          `${plan.input.units.length} units) by ${actor}: ${(e as Error).message}`,
      )
      res.status(500).json({
        message:
          "No se pudo guardar. Ningún cambio fue aplicado (la operación se revierte completa).",
      })
      return
    }
  }

  const rows = await listProductAdminRows(req.scope)

  if (plan.diffs.length > 0) {
    // Written AFTER the workflow on purpose, same reasoning as the Precios
    // route: a workflow failure must leave zero audit rows, and the inverse
    // edge — prices changed but the audit write failed — must not surface as
    // a request error, because the change DID persist and a 500 would invite
    // a retry that double-writes nothing but confusion.
    try {
      const priceHistory =
        req.scope.resolve<PriceHistoryModuleService>(PRICE_HISTORY_MODULE)
      await priceHistory.createPriceChanges(
        plan.diffs.map((diff) => ({
          variant_id: diff.variant_id,
          variant_sku: diff.variant_sku,
          tier: diff.tier,
          price_list_id: diff.price_list_id,
          currency_code: PRODUCE_CURRENCY,
          // The audit table is shared with the Precios screen, which writes
          // colones. Céntimos here would leave one column holding two scales.
          previous_amount:
            diff.previous_centimos === null ? null : toMedusaAmount(diff.previous_centimos),
          new_amount: toMedusaAmount(diff.next_centimos),
          changed_by: actor,
          source: "admin-api",
        })),
      )
    } catch (e) {
      logger.error(
        `produce-catalog: AUDIT WRITE FAILED for ${plan.diffs.length} diffs ` +
          `(prices DID change): ${(e as Error).message}`,
      )
      res.json({
        rows,
        counts: countCatalog(rows),
        saved: { prices: plan.diffs.length, units: plan.input.units.length },
        audit_warning:
          "Los cambios se guardaron, pero el registro de historial falló. Reporte esto al desarrollador.",
      })
      return
    }
  }

  logger.info(
    `produce-catalog: batch prices=${plan.diffs.length} units=${plan.input.units.length} ` +
      `actor=${actor} duration=${Date.now() - startedAt}ms result=ok`,
  )

  res.json({
    rows,
    counts: countCatalog(rows),
    saved: { prices: plan.diffs.length, units: plan.input.units.length },
  })
}
