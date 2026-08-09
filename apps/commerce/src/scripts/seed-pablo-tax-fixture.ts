import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * DEV FIXTURE ONLY — Costa Rica IVA brackets. NOT a fiscal rule.
 * Production blocker: docs/adr/0012-iva-rate-is-a-development-fixture.md
 *
 * VAT here is PER PRODUCT, not one global constant. Costa Rica does not tax
 * all food alike: much of the canasta básica tributaria — a large share of
 * fresh produce — is 1%, while everything else is the general 13%. Which
 * bracket a product falls in is decided by its CABYS code, by the client's
 * accountant.
 *
 * Shape (native Medusa, no custom fields, no migration to reclassify):
 *
 *   - DEFAULT rate on the CR tax region = REDUCED (1%). Working default while
 *     the accountant classifies; anything unclassified lands here.
 *   - OVERRIDE rate = GENERAL (13%), carrying one tax_rate_rule per product.
 *     Moving a product between brackets is adding/removing a rule.
 *
 * Reclassifying is therefore data, not a schema change — which is the whole
 * point: we can have some products at 1% and others at 13% today.
 *
 * Run: npx medusa exec ./src/scripts/seed-pablo-tax-fixture.ts
 * Safe to re-run.
 */

/** DEV VALUES. Neither is a fiscal statement; both await the accountant. */
const REDUCED_RATE = 1 // canasta básica tributaria — working default
const GENERAL_RATE = 13 // tarifa general

/**
 * Product handles that sit in the GENERAL (13%) bracket.
 *
 * EMPTY ON PURPOSE: nothing is classified until the accountant answers. While
 * this is empty every product inherits the 1% default, which is the
 * deliberately conservative working assumption — see ADR-0012 for the two
 * questions still open with the accountant.
 */
const GENERAL_BRACKET_HANDLES: string[] = []

export default async function seedTaxFixture({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const taxModule = container.resolve(Modules.TAX)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const [region] = await taxModule.listTaxRegions({ country_code: "cr" })
  if (!region) {
    logger.error("No CR tax region — run seed-pablo-produce first.")
    return
  }

  const existing = await taxModule.listTaxRates({ tax_region_id: region.id })
  const byCode = new Map(existing.map((r) => [r.code, r]))

  // 1. Default bracket: reduced. Everything unclassified inherits this.
  if (byCode.has("IVA-REDUCIDO-FIXTURE")) {
    logger.warn("IVA reduced default already present — leaving it alone.")
  } else {
    // The old flat-13% fixture is the default until we replace it.
    const stale = byCode.get("IVA-FIXTURE")
    if (stale) {
      await taxModule.deleteTaxRates([stale.id])
      logger.info("Removed the old flat 13% IVA-FIXTURE default.")
    }
    await taxModule.createTaxRates({
      tax_region_id: region.id,
      name: `IVA reducido ${REDUCED_RATE}% (FIXTURE desarrollo — canasta básica, por confirmar con contador)`,
      code: "IVA-REDUCIDO-FIXTURE",
      rate: REDUCED_RATE,
      is_default: true,
    })
    logger.info(`IVA default set to ${REDUCED_RATE}% (fixture, NOT a fiscal rule).`)
  }

  // 2. Override bracket: general rate, one rule per classified product.
  const handles = GENERAL_BRACKET_HANDLES
  let productIds: string[] = []
  if (handles.length > 0) {
    const { data: products } = await query.graph({
      entity: "product",
      fields: ["id", "handle"],
      filters: { handle: handles },
    })
    productIds = (products as { id: string }[]).map((p) => p.id)
    const missing = handles.length - productIds.length
    if (missing > 0) {
      logger.warn(`${missing} handle(s) in GENERAL_BRACKET_HANDLES matched no product.`)
    }
  }

  if (byCode.has("IVA-GENERAL-FIXTURE")) {
    logger.warn("IVA general override already present — leaving it alone.")
  } else {
    await taxModule.createTaxRates({
      tax_region_id: region.id,
      name: `IVA general ${GENERAL_RATE}% (FIXTURE desarrollo — por confirmar con contador)`,
      code: "IVA-GENERAL-FIXTURE",
      rate: GENERAL_RATE,
      is_default: false,
      rules: productIds.map((id) => ({ reference: "product", reference_id: id })),
    })
    logger.info(
      `IVA general override created at ${GENERAL_RATE}% covering ${productIds.length} product(s).`,
    )
  }

  logger.info(
    "IVA fixture ready. Per-product brackets: default " +
      `${REDUCED_RATE}%, override ${GENERAL_RATE}%. NOT a fiscal rule — see ADR-0012.`,
  )
}
