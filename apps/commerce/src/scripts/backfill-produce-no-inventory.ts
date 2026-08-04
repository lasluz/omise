import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateProductVariantsWorkflow } from "@medusajs/medusa/core-flows"

/**
 * One-off: flip already-seeded produce variants to manage_inventory=false
 * (seed now does this for fresh databases). Safe to re-run.
 * Run with: npx medusa exec ./src/scripts/backfill-produce-no-inventory.ts
 */
const PRODUCE_SKUS = [
  "TOMATE-KG",
  "TOMATE-BANDEJA-2KG",
  "AGUACATE-UNIDAD",
  "BANANO-CAJA-18KG",
  "PAPA-KG",
  "PAPA-SACO-10KG",
  "CULANTRO-ROLLO",
]

export default async function backfill({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  await updateProductVariantsWorkflow(container).run({
    input: {
      selector: { sku: PRODUCE_SKUS },
      update: { manage_inventory: false },
    },
  })
  logger.info(`manage_inventory=false set on ${PRODUCE_SKUS.length} produce variants.`)
}
