import type {
  AuthenticatedMedusaRequest,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { z } from "zod"

import { PRODUCE_CATALOG_MODULE } from "../../../modules/produce-catalog"
import type { ProduceCatalogModuleService } from "../../../modules/produce-catalog/service"
import {
  CATEGORY_LABELS,
  PRODUCE_CATEGORIES,
  TAX_BRACKETS,
  UNIT_LABELS,
  UNITS_OF_SALE,
} from "../../../utils/cabys-catalog"
import { MAX_CENTIMOS, toMedusaAmount } from "../../../utils/money"
import {
  countCatalog,
  listProductAdminRows,
  PRODUCE_CURRENCY,
} from "../../../utils/produce-catalog-rows"

/**
 * Every row of the product management screen, plus the counts the header
 * needs. Admin-authenticated by Medusa's /admin protection.
 *
 * One request for the whole catalog: 178 rows is small, and the screen's
 * filtering and search run in the browser so the owner never waits on a round
 * trip while narrowing 176 unpriced products down to the ten he is working on.
 */
export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  const rows = await listProductAdminRows(_req.scope)
  res.json({ rows, counts: countCatalog(rows) })
}

/**
 * Add a product the spreadsheet never had.
 *
 * Created as a DRAFT regardless of how complete it is: publishing is a
 * separate, explicitly gated act (see `[id]/route.ts`), so a product cannot
 * reach the storefront as a side effect of being typed in.
 *
 * The CABYS code is optional here on purpose. The owner knows he sells a
 * thing before the accountant has classified it — that is exactly how Fresa
 * and Culantro castilla got into the catalog — and refusing the product would
 * only push him back to writing it on paper. Without a code it simply cannot
 * be published.
 */

const Body = z
  .object({
    name: z.string().trim().min(1, "El nombre es obligatorio").max(120),
    /** 13 digits, TEXT — every CABYS code starts with a zero. */
    cabys_code: z
      .string()
      .trim()
      .regex(/^\d{13}$/, "El código CABYS son 13 dígitos")
      .nullable()
      .optional(),
    cabys_name: z.string().trim().max(255).nullable().optional(),
    tax_bracket: z.enum(TAX_BRACKETS).nullable().optional(),
    category: z.enum(PRODUCE_CATEGORIES),
    unit_of_sale: z.enum(UNITS_OF_SALE),
    price_centimos: z.number().int().nonnegative().max(MAX_CENTIMOS).optional(),
  })
  .strict()

/** `Tomate cherry` -> `tomate-cherry`, matching the imported catalog. */
function toHandle(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const link = req.scope.resolve(ContainerRegistrationKeys.LINK)

  const parsed = Body.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({
      message: "No se pudo crear el producto.",
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    })
    return
  }
  const body = parsed.data
  const handle = toHandle(body.name)
  if (!handle) {
    res.status(400).json({ message: "El nombre no produce un identificador válido." })
    return
  }

  const { data: clashes } = await query.graph({
    entity: "product",
    fields: ["id", "title"],
    filters: { handle },
  })
  if (clashes.length > 0) {
    res.status(409).json({
      message: `Ya existe un producto con ese nombre ("${clashes[0]!.title}").`,
    })
    return
  }

  const [{ data: categories }, { data: channels }, { data: profiles }] = await Promise.all([
    query.graph({ entity: "product_category", fields: ["id", "name"] }),
    query.graph({ entity: "sales_channel", fields: ["id"] }),
    query.graph({ entity: "shipping_profile", fields: ["id"] }),
  ])
  const categoryId = (categories as Array<{ id: string; name: string }>).find(
    (category) => category.name === CATEGORY_LABELS[body.category],
  )?.id
  const salesChannelId = (channels as Array<{ id: string }>)[0]?.id
  const shippingProfileId = (profiles as Array<{ id: string }>)[0]?.id
  if (!shippingProfileId) {
    res.status(500).json({
      message: "Falta el perfil de envío base. Ejecute el seed antes de crear productos.",
    })
    return
  }

  const { result: created } = await createProductsWorkflow(req.scope).run({
    input: {
      products: [
        {
          title: body.name,
          handle,
          status: ProductStatus.DRAFT,
          ...(categoryId ? { category_ids: [categoryId] } : {}),
          shipping_profile_id: shippingProfileId,
          ...(salesChannelId ? { sales_channels: [{ id: salesChannelId }] } : {}),
          options: [{ title: "Presentación", values: [UNIT_LABELS[body.unit_of_sale]] }],
          variants: [
            {
              title: UNIT_LABELS[body.unit_of_sale],
              options: { ["Presentación"]: UNIT_LABELS[body.unit_of_sale] },
              // ADR-0004: availability is a toggle, never a unit count.
              manage_inventory: false,
              ...(body.price_centimos !== undefined
                ? {
                    prices: [
                      {
                        amount: toMedusaAmount(body.price_centimos),
                        currency_code: PRODUCE_CURRENCY,
                      },
                    ],
                  }
                : {}),
            },
          ],
        },
      ],
    },
  })

  const product = created[0]!
  const variantId = (product.variants ?? [])[0]?.id

  const produceCatalog =
    req.scope.resolve<ProduceCatalogModuleService>(PRODUCE_CATALOG_MODULE)

  const [classification] = await produceCatalog.createProduceClassifications([
    {
      cabys_code: body.cabys_code ?? null,
      cabys_name: body.cabys_name ?? null,
      tax_bracket: body.tax_bracket ?? null,
      category: body.category,
      is_available: true,
      is_archived: false,
      // Missing something only the client or the accountant can supply.
      is_incomplete: !body.cabys_code,
      // The owner picked this unit himself, so there is nothing to review.
      needs_unit_review: false,
      source: "manual",
    },
  ])
  await link.create([
    {
      [Modules.PRODUCT]: { product_id: product.id },
      [PRODUCE_CATALOG_MODULE]: { produce_classification_id: classification.id },
    },
  ])

  if (variantId) {
    const [presentation] = await produceCatalog.createProducePresentations([
      { unit_of_sale: body.unit_of_sale },
    ])
    await link.create([
      {
        [Modules.PRODUCT]: { product_variant_id: variantId },
        [PRODUCE_CATALOG_MODULE]: { produce_presentation_id: presentation.id },
      },
    ])
  }

  logger.info(
    `produce-catalog: created product=${product.id} handle=${handle} ` +
      `cabys=${body.cabys_code ?? "none"} actor=${req.auth_context?.actor_id ?? null}`,
  )

  const rows = await listProductAdminRows(req.scope)
  res.status(201).json({ rows, counts: countCatalog(rows), product_id: product.id })
}
