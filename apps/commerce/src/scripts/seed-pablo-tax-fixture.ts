import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  GENERAL_RATE,
  REDUCED_RATE,
  syncIvaBrackets,
} from "../utils/iva-brackets"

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
 *   - DEFAULT rate on the CR tax region = REDUCED (1%). Anything unclassified
 *     lands here, which is the conservative direction.
 *   - OVERRIDE rate = GENERAL (13%), carrying one tax_rate_rule per product.
 *     Moving a product between brackets is adding/removing a rule.
 *
 * What changed: the general bracket used to be a hand-maintained list of
 * handles in this file, which was empty, so nothing was ever classified. The
 * brackets now come from the accountant's own CABYS spreadsheet, stored on
 * `produce_classification` and turned into rules by `syncIvaBrackets`. This
 * script is the standalone entry point to that sync; the catalog importer
 * runs it too.
 *
 * Run: npx medusa exec ./src/scripts/seed-pablo-tax-fixture.ts
 * Safe to re-run — it reconciles rules rather than recreating rates.
 */
export default async function seedTaxFixture({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  const result = await syncIvaBrackets(container)

  logger.info(
    `IVA brackets synced: default ${REDUCED_RATE}%, override ${GENERAL_RATE}% ` +
      `covering ${result.generalProductCount} product(s) ` +
      `(rules +${result.rulesAdded} / -${result.rulesRemoved}).`,
  )
  if (result.generalProductCount === 0) {
    logger.warn(
      "No product is in the general bracket. Run " +
        "`npx medusa exec ./src/scripts/import-cabys-catalog.ts` to load the " +
        "accountant's classification, or everything will be charged at 1%.",
    )
  }
  logger.info("NOT a fiscal rule — see ADR-0012 for the two questions still open.")
}
