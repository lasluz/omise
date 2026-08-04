import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Resolves the ACTIVE price list that backs each pricing tier, via
 * customer_group.metadata.price_tier -> price list rule (customer.groups.id).
 * The tier -> list mapping is resolved server-side ONLY — clients never send
 * price list ids.
 */
export type TierPriceLists = {
  REGULAR?: { price_list_id: string; customer_group_id: string }
  SPECIAL?: { price_list_id: string; customer_group_id: string }
}

export async function resolveTierPriceLists(
  container: MedusaContainer,
): Promise<TierPriceLists> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: groups } = await query.graph({
    entity: "customer_group",
    fields: ["id", "metadata"],
  })
  const groupTier = new Map<string, string>()
  for (const g of groups) {
    const tier = g?.metadata?.price_tier
    if (typeof tier === "string") groupTier.set(g!.id, tier)
  }

  const { data: priceLists } = await query.graph({
    entity: "price_list",
    fields: ["id", "status", "price_list_rules.attribute", "price_list_rules.value"],
  })

  const result: TierPriceLists = {}
  for (const pl of priceLists as unknown as {
    id: string
    status: string
    price_list_rules?: { attribute: string; value: unknown }[]
  }[]) {
    if (pl.status !== "active") continue
    const rule = (pl.price_list_rules ?? []).find(
      (r) => r.attribute === "customer.groups.id",
    )
    const values = Array.isArray(rule?.value) ? rule.value : [rule?.value]
    for (const groupId of values) {
      const tier = groupTier.get(groupId as string)
      if (tier === "REGULAR" || tier === "SPECIAL") {
        result[tier] = { price_list_id: pl.id, customer_group_id: groupId as string }
      }
    }
  }
  return result
}
