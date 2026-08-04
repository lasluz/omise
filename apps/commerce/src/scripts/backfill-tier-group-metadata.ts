import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * One-off: stamp metadata.price_tier on the already-seeded Pablo customer
 * groups (fresh seeds now include it). Safe to re-run.
 * Run with: npx medusa exec ./src/scripts/backfill-tier-group-metadata.ts
 */
export default async function backfill({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const customerModule = container.resolve(Modules.CUSTOMER)

  const groups = await customerModule.listCustomerGroups({})
  for (const group of groups) {
    const tier = group.name.includes("REGULAR")
      ? "REGULAR"
      : group.name.includes("SPECIAL")
        ? "SPECIAL"
        : undefined
    if (!tier) continue
    await customerModule.updateCustomerGroups(group.id, {
      metadata: { ...(group.metadata ?? {}), price_tier: tier },
    })
    logger.info(`group "${group.name}" -> metadata.price_tier=${tier}`)
  }
}
