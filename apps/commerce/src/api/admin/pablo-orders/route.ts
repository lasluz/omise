import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  OPERATIONAL_STATUSES,
  PABLO_PROVINCES,
  type OperationalStatus,
} from "../../../utils/pablo-config"

/**
 * Pablo's review queue: orders in the operational flow, filterable by
 * status (default PENDING_REVIEW). Returns everything the review needs:
 * contact, province, address, notes, lines, totals, applied tier.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const statusParam = (req.query.status as string) ?? "PENDING_REVIEW"
  if (!OPERATIONAL_STATUSES.includes(statusParam as OperationalStatus)) {
    res.status(400).json({ message: `Estado desconocido: ${statusParam}` })
    return
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  // "*items" (full relation), not a hand-picked field list: order totals are
  // computed from complete item rows — with partial item fields the computed
  // totals silently come back as 0.
  const { data: orders } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "created_at",
      "currency_code",
      "email",
      "metadata",
      "item_subtotal",
      "tax_total",
      "shipping_total",
      "total",
      "shipping_address.*",
      "items.*",
    ],
    filters: {},
  })

  const rows = (orders as unknown as {
    id: string
    display_id: number
    created_at: string
    currency_code: string
    email: string | null
    metadata: Record<string, unknown> | null
    item_subtotal: number
    tax_total: number
    shipping_total: number
    total: number
    shipping_address?: {
      first_name: string | null
      last_name: string | null
      phone: string | null
      province: string | null
      address_1: string | null
      address_2: string | null
    } | null
    items: {
      id: string
      product_title: string | null
      variant_title: string | null
      quantity: number
      unit_price: number
      total: number
    }[]
  }[])
    .filter((o) => o.metadata?.operational_status === statusParam)
    .map((o) => ({
      id: o.id,
      display_id: o.display_id,
      created_at: o.created_at,
      currency_code: o.currency_code,
      customer_name: [o.shipping_address?.first_name, o.shipping_address?.last_name]
        .filter(Boolean)
        .join(" "),
      phone: o.shipping_address?.phone ?? null,
      email: o.email,
      province_code: o.shipping_address?.province ?? null,
      province:
        PABLO_PROVINCES[o.shipping_address?.province ?? ""] ??
        o.shipping_address?.province ??
        null,
      address: [o.shipping_address?.address_1, o.shipping_address?.address_2]
        .filter(Boolean)
        .join(" — "),
      notes: (o.metadata?.delivery_notes as string) ?? null,
      applied_tier: (o.metadata?.applied_tier as string) ?? null,
      operational_status: o.metadata?.operational_status,
      payment_state: (o.metadata?.payment_state as string) ?? null,
      item_subtotal: o.item_subtotal,
      tax_total: o.tax_total,
      shipping_total: o.shipping_total,
      total: o.total,
      items: (o.items ?? []).map((i) => ({
        product: i.product_title,
        presentation: i.variant_title,
        quantity: i.quantity,
        unit_price: i.unit_price,
        total: i.total,
      })),
    }))
    .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))

  res.json({ orders: rows, status: statusParam })
}
