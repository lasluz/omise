import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * DEV FIXTURE ONLY — creates a default tax rate on the Costa Rica tax region
 * so the IVA line can be exercised end to end. The rate below is NOT a
 * confirmed fiscal rule: the real rate/category per product type must be
 * confirmed by Pablo and his accountant before production (production
 * blocker, ADR-0003). Safe to re-run.
 *
 * Run: npx medusa exec ./src/scripts/seed-pablo-tax-fixture.ts
 */
const FIXTURE_RATE = 13 // percent — placeholder, NOT a fiscal statement

export default async function seedTaxFixture({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const taxModule = container.resolve(Modules.TAX)

  const regions = await taxModule.listTaxRegions({ country_code: "cr" })
  const region = regions[0]
  if (!region) {
    logger.error("No CR tax region — run seed-pablo-produce first.")
    return
  }
  const existing = await taxModule.listTaxRates({ tax_region_id: region.id })
  if (existing.some((r) => r.code === "IVA-FIXTURE")) {
    logger.warn("IVA fixture rate already present — nothing to do.")
    return
  }
  await taxModule.createTaxRates({
    tax_region_id: region.id,
    name: "IVA (FIXTURE desarrollo — tasa por confirmar con contador)",
    code: "IVA-FIXTURE",
    rate: FIXTURE_RATE,
    is_default: true,
  })
  logger.info(
    `IVA fixture creado: ${FIXTURE_RATE}% (etiquetado como fixture; NO es regla fiscal).`,
  )
}
