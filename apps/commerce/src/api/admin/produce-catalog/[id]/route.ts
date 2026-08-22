import type {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { z } from "zod"

import { PRODUCE_CATALOG_MODULE } from "../../../../modules/produce-catalog"
import type { ProduceCatalogModuleService } from "../../../../modules/produce-catalog/service"
import {
  BLOCKER_LABELS,
  countCatalog,
  getProductAdminRows,
  listProductAdminRows,
} from "../../../../utils/produce-catalog-rows"

/**
 * The one-click actions: availability, archive/unarchive, publish/unpublish.
 *
 * These are deliberately NOT part of the batch. Marking something agotado is
 * the daily gesture — the owner does it standing in the warehouse — and making
 * him press Guardar afterwards would turn a one-click action into two, with a
 * window where the storefront still sells what he just ran out of.
 */

const Body = z
  .object({
    is_available: z.boolean().optional(),
    is_archived: z.boolean().optional(),
    publish: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, {
    message: "No hay ningún cambio en la solicitud",
  })

async function loadClassification(
  scope: AuthenticatedMedusaRequest["scope"],
  productId: string,
) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "produce_classification.id",
      "produce_classification.is_available",
      "produce_classification.is_archived",
    ],
    filters: { id: productId },
  })
  const product = (data as unknown as Array<{
    produce_classification?:
      | { id: string; is_available: boolean; is_archived: boolean }
      | Array<{ id: string; is_available: boolean; is_archived: boolean }>
      | null
  }>)[0]
  if (!product) return null
  // A 1:1 link reads back as an object or a single-element array depending on
  // how Medusa resolved the cardinality; both shapes are real.
  const linked = product.produce_classification
  return (Array.isArray(linked) ? linked[0] : linked) ?? null
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const productId = req.params.id!
  const actor = req.auth_context?.actor_id ?? null

  const parsed = Body.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({
      message: "Solicitud inválida.",
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    })
    return
  }
  const body = parsed.data

  const classification = await loadClassification(req.scope, productId)
  if (!classification) {
    res.status(404).json({ message: "Este producto no está en el catálogo de frutas y verduras." })
    return
  }

  // Publishing is gated on the same rule the table renders, read fresh from
  // the database — never on what the browser believed when it drew the row.
  if (body.publish === true) {
    const rows = await getProductAdminRows(req.scope, productId)
    const blocked = rows.filter((row) => row.blockers.length > 0)
    if (blocked.length > 0) {
      const missing = [...new Set(blocked.flatMap((row) => row.blockers))]
        .map((blocker) => BLOCKER_LABELS[blocker])
        .join(", ")
      res.status(400).json({
        message: `No se puede publicar: ${missing}.`,
        blockers: [...new Set(blocked.flatMap((row) => row.blockers))],
      })
      return
    }
  }

  const produceCatalog =
    req.scope.resolve<ProduceCatalogModuleService>(PRODUCE_CATALOG_MODULE)

  const classificationUpdate: Record<string, unknown> = { id: classification.id }
  if (body.is_available !== undefined) classificationUpdate.is_available = body.is_available
  if (body.is_archived !== undefined) classificationUpdate.is_archived = body.is_archived

  if (Object.keys(classificationUpdate).length > 1) {
    await produceCatalog.updateProduceClassifications([classificationUpdate])
  }

  // Archiving forces the product off the storefront. Leaving an archived
  // product published would keep selling something the owner just retired,
  // which is the one outcome archiving exists to prevent.
  const nextStatus =
    body.is_archived === true
      ? ProductStatus.DRAFT
      : body.publish === true
        ? ProductStatus.PUBLISHED
        : body.publish === false
          ? ProductStatus.DRAFT
          : null

  if (nextStatus) {
    await updateProductsWorkflow(req.scope).run({
      input: { selector: { id: productId }, update: { status: nextStatus } },
    })
  }

  logger.info(
    `produce-catalog: product=${productId} ` +
      `available=${body.is_available ?? "—"} archived=${body.is_archived ?? "—"} ` +
      `publish=${body.publish ?? "—"} actor=${actor}`,
  )

  const rows = await listProductAdminRows(req.scope)
  res.json({ rows, counts: countCatalog(rows) })
}
