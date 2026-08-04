import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { z } from "zod"
import { MADE_TO_ORDER_MODULE } from "../../../../../modules/made-to-order"
import type { MadeToOrderModuleService } from "../../../../../modules/made-to-order/service"

/**
 * Admin CRUD for a product's made-to-order lead time (spike proof 9/10
 * plumbing: custom model consumed through a custom route, then surfaced by
 * an admin widget). Authenticated by Medusa's /admin route protection.
 */

const PostBody = z.object({
  lead_time_days: z.number().int().min(0),
  note: z.string().max(500).nullable().optional(),
})

type LeadTimeRecord = {
  id: string
  lead_time_days: number
  note: string | null
}

async function findLeadTime(
  req: MedusaRequest,
  productId: string,
): Promise<LeadTimeRecord | null> {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "product_lead_time.*"],
    filters: { id: productId },
  })
  const product = data[0] as
    | { product_lead_time?: LeadTimeRecord | null }
    | undefined
  return product?.product_lead_time ?? null
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const leadTime = await findLeadTime(req, req.params.id!)
  res.json({ lead_time: leadTime })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const productId = req.params.id!
  const body = PostBody.parse(req.body)
  const mto = req.scope.resolve<MadeToOrderModuleService>(MADE_TO_ORDER_MODULE)

  const existing = await findLeadTime(req, productId)
  if (existing) {
    const updated = await mto.updateProductLeadTimes({
      id: existing.id,
      lead_time_days: body.lead_time_days,
      note: body.note ?? null,
    })
    res.json({ lead_time: updated })
    return
  }

  const created = await mto.createProductLeadTimes({
    lead_time_days: body.lead_time_days,
    note: body.note ?? null,
  })
  const link = req.scope.resolve(ContainerRegistrationKeys.LINK)
  await link.create({
    [Modules.PRODUCT]: { product_id: productId },
    [MADE_TO_ORDER_MODULE]: { product_lead_time_id: created.id },
  })
  res.json({ lead_time: created })
}
