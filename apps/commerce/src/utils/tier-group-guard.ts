import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/**
 * Single-tier rule: a customer may belong to AT MOST ONE pricing-tier
 * customer group (a group carrying metadata.price_tier).
 *
 * Why (verified on Medusa 2.18, 2026-08-04): with a customer in two tier
 * groups the price engine silently applies ONE of the overlapping price
 * lists (observed: the cheapest won — REGULAR+SPECIAL yielded the SPECIAL
 * price). That makes the applied tier non-deterministic as a business
 * contract and un-attributable in our order snapshot. Older Medusa versions
 * ignored the lists entirely (medusa#11875/#13034), so behavior also varies
 * by version. One tier ≡ one group, enforced at the admin API boundary.
 *
 * Known bypass: direct module-service calls skip HTTP middleware. Accepted
 * for now — Pablo operates through the Admin; revisit if programmatic
 * assignment paths appear.
 */
export async function assertSingleTierMembership(
  container: MedusaContainer,
  additions: { customerId: string; groupId: string }[],
  removedGroupIdsByCustomer: Map<string, Set<string>> = new Map(),
): Promise<void> {
  if (additions.length === 0) return
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const groupIds = [...new Set(additions.map((a) => a.groupId))]
  const { data: targetGroups } = await query.graph({
    entity: "customer_group",
    fields: ["id", "name", "metadata"],
    filters: { id: groupIds },
  })
  const tierByGroup = new Map<string, string>()
  for (const g of targetGroups) {
    if (g && typeof g.metadata?.price_tier === "string") {
      tierByGroup.set(g.id, g.metadata.price_tier)
    }
  }

  for (const { customerId, groupId } of additions) {
    const targetTier = tierByGroup.get(groupId)
    if (!targetTier) continue // not a pricing group — no rule to enforce

    const { data: customers } = await query.graph({
      entity: "customer",
      fields: ["id", "email", "groups.id", "groups.name", "groups.metadata"],
      filters: { id: customerId },
    })
    const removed = removedGroupIdsByCustomer.get(customerId) ?? new Set()
    const existingTierGroup = (customers[0]?.groups ?? []).find(
      (g) =>
        g != null &&
        g.id !== groupId &&
        !removed.has(g.id) &&
        typeof g.metadata?.price_tier === "string",
    )
    if (existingTierGroup) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `El cliente ${customers[0]?.email ?? customerId} ya pertenece al grupo de precio ` +
          `"${existingTierGroup.name}". Un cliente solo puede tener UN nivel de precio: ` +
          `quítelo de ese grupo primero (o haga el cambio quitando y agregando en la misma operación).`,
      )
    }
  }
}
