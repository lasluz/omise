import type { ExecArgs } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  ModuleRegistrationName,
  Modules,
  PriceListStatus,
  ProductStatus,
} from "@medusajs/framework/utils"
import {
  createCustomerGroupsWorkflow,
  createPriceListsWorkflow,
  createProductCategoriesWorkflow,
  createRegionsWorkflow,
  createShippingOptionsWorkflow,
  createProductsWorkflow,
  createTaxRegionsWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"

/**
 * Seed for the Pablo (Costa Rica produce distributor) vertical slice.
 * Run with:  npx medusa exec ./src/scripts/seed-pablo-produce.ts
 *
 * Additive and idempotent-ish: aborts if the Costa Rica region already
 * exists. Everything here is PROVISIONAL client data pending Pablo's
 * discovery answers (sales/clients/pablo/discovery.md):
 * - Tier display names ("Precio hogar/cliente/especial") are placeholder copy.
 * - Prices are realistic CRC guesses, VAT treatment unconfirmed.
 * - Delivery is a single ₡0 "por confirmar" option — zones/fees unknown.
 *
 * Pricing model (ADR-0002): HOUSEHOLD = the variant's base CRC price (what
 * any guest sees — no group needed). REGULAR / SPECIAL = native customer
 * groups + price lists (type "override") with a customer.groups.id rule.
 * IMPORTANT: a customer must belong to AT MOST ONE group — Medusa ignores
 * group price lists when a customer is in several (medusa#11875, #13034).
 */

const TIERS = {
  REGULAR: "Clientes regulares (REGULAR)",
  SPECIAL: "Clientes especiales (SPECIAL)",
} as const

/** Catalog: name, handle, unit-of-sale variants with per-tier CRC prices. */
const CATALOG = [
  {
    title: "Tomate",
    handle: "tomate",
    description: "Tomate fresco de temporada.",
    variants: [
      // sold by weight AND by tray — proves two units on one product
      { unit: "Kilogramo", sku: "TOMATE-KG", household: 1500, regular: 1300, special: 1150 },
      { unit: "Bandeja 2 kg", sku: "TOMATE-BANDEJA-2KG", household: 2800, regular: 2450, special: 2200 },
    ],
  },
  {
    title: "Aguacate Hass",
    handle: "aguacate-hass",
    description: "Aguacate Hass listo para madurar en casa.",
    variants: [
      // sold by unit
      { unit: "Unidad", sku: "AGUACATE-UNIDAD", household: 950, regular: 850, special: 780 },
    ],
  },
  {
    title: "Banano criollo",
    handle: "banano-criollo",
    description: "Banano criollo por caja para negocio o consumo alto.",
    variants: [
      // sold by box
      { unit: "Caja 18 kg", sku: "BANANO-CAJA-18KG", household: 9500, regular: 8600, special: 7900 },
    ],
  },
  {
    title: "Papa",
    handle: "papa",
    description: "Papa lavada de altura.",
    variants: [
      { unit: "Kilogramo", sku: "PAPA-KG", household: 1200, regular: 1050, special: 950 },
      { unit: "Saco 10 kg", sku: "PAPA-SACO-10KG", household: 10500, regular: 9200, special: 8400 },
    ],
  },
  {
    title: "Culantro coyote",
    handle: "culantro-coyote",
    description: "Culantro coyote fresco por rollo.",
    variants: [
      { unit: "Rollo", sku: "CULANTRO-ROLLO", household: 600, regular: 500, special: 450 },
    ],
  },
] as const

export default async function seedPabloProduce({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const fulfillmentModuleService = container.resolve(
    ModuleRegistrationName.FULFILLMENT,
  )

  // ---- Guard: don't double-seed -------------------------------------------
  const { data: existingRegions } = await query.graph({
    entity: "region",
    fields: ["id", "name"],
    filters: { name: "Costa Rica" },
  })
  if (existingRegions.length > 0) {
    logger.warn("Region 'Costa Rica' already exists — aborting seed (already ran?).")
    return
  }

  // ---- Store: add CRC to supported currencies ------------------------------
  logger.info("Adding CRC to store currencies...")
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id", "supported_currencies.currency_code", "supported_currencies.is_default"],
  })
  const store = stores[0]
  if (!store) throw new Error("No store found — run db:migrate first.")
  const currencies = (store.supported_currencies ?? []).map((c) => ({
    currency_code: c!.currency_code!,
    is_default: Boolean(c!.is_default),
  }))
  if (!currencies.some((c) => c.currency_code === "crc")) {
    await updateStoresWorkflow(container).run({
      input: {
        selector: { id: store.id },
        update: {
          supported_currencies: [...currencies, { currency_code: "crc", is_default: false }],
        },
      },
    })
  }

  // ---- Region + taxes -------------------------------------------------------
  logger.info("Creating Costa Rica region (CRC)...")
  const { result: regionResult } = await createRegionsWorkflow(container).run({
    input: {
      regions: [
        {
          name: "Costa Rica",
          currency_code: "crc",
          countries: ["cr"],
          payment_providers: ["pp_system_default"],
        },
      ],
    },
  })
  const region = regionResult[0]!

  await createTaxRegionsWorkflow(container).run({
    input: [{ country_code: "cr", provider_id: "tp_system" }],
  })

  // ---- Delivery: CR service zone + provisional free option -----------------
  logger.info("Creating Costa Rica delivery zone + provisional shipping option...")
  const { data: fulfillmentSets } = await query.graph({
    entity: "fulfillment_set",
    fields: ["id", "name"],
  })
  const fulfillmentSet = fulfillmentSets[0]
  if (!fulfillmentSet) throw new Error("No fulfillment set found — run the base seed first.")

  const serviceZone = await fulfillmentModuleService.createServiceZones({
    name: "Costa Rica",
    fulfillment_set_id: fulfillmentSet.id,
    geo_zones: [{ country_code: "cr", type: "country" }],
  })

  const { data: shippingProfiles } = await query.graph({
    entity: "shipping_profile",
    fields: ["id"],
  })
  const shippingProfile = shippingProfiles[0]!

  await createShippingOptionsWorkflow(container).run({
    input: [
      {
        // ₡0 provisional: Pablo hasn't confirmed delivery fees/zones yet.
        name: "Entrega a domicilio (por confirmar)",
        price_type: "flat",
        provider_id: "manual_manual",
        service_zone_id: serviceZone.id,
        shipping_profile_id: shippingProfile.id,
        type: {
          label: "Entrega",
          description: "Entrega a domicilio — tarifa por confirmar con Pablo.",
          code: "entrega-cr",
        },
        prices: [
          { currency_code: "crc", amount: 0 },
          { region_id: region.id, amount: 0 },
        ],
        rules: [
          { attribute: "enabled_in_store", value: "true", operator: "eq" },
          { attribute: "is_return", value: "false", operator: "eq" },
        ],
      },
    ],
  })

  // ---- Customer groups (one per non-default tier) ---------------------------
  // metadata.price_tier is the machine-readable tier id: the order-placed
  // subscriber and the price-audit trail attribute by it, never by name.
  logger.info("Creating customer groups REGULAR / SPECIAL...")
  const { result: groups } = await createCustomerGroupsWorkflow(container).run({
    input: {
      customersData: [
        { name: TIERS.REGULAR, metadata: { price_tier: "REGULAR" } },
        { name: TIERS.SPECIAL, metadata: { price_tier: "SPECIAL" } },
      ],
    },
  })
  const regularGroup = groups.find((g) => g.name === TIERS.REGULAR)!
  const specialGroup = groups.find((g) => g.name === TIERS.SPECIAL)!

  // ---- Catalog ---------------------------------------------------------------
  logger.info("Creating produce catalog...")
  const { data: salesChannels } = await query.graph({
    entity: "sales_channel",
    fields: ["id", "name"],
  })
  const salesChannel = salesChannels[0]!

  const { result: categories } = await createProductCategoriesWorkflow(container).run({
    input: {
      product_categories: [{ name: "Frutas y Verduras", is_active: true }],
    },
  })

  await createProductsWorkflow(container).run({
    input: {
      products: CATALOG.map((product) => ({
        title: product.title,
        handle: product.handle,
        description: product.description,
        category_ids: [categories[0]!.id],
        status: ProductStatus.PUBLISHED,
        shipping_profile_id: shippingProfile.id,
        options: [
          {
            title: "Presentación",
            values: product.variants.map((v) => v.unit),
          },
        ],
        variants: product.variants.map((v) => ({
          title: v.unit,
          sku: v.sku,
          options: { ["Presentación"]: v.unit },
          // Whether Pablo tracks stock is an OPEN discovery question (#18);
          // until confirmed, produce doesn't manage inventory — otherwise
          // carts fail on missing stock levels.
          manage_inventory: false,
          // Base price = HOUSEHOLD tier (what guests see, no group required)
          prices: [{ amount: v.household, currency_code: "crc" }],
        })),
        sales_channels: [{ id: salesChannel.id }],
      })),
    },
  })

  // Map SKUs -> variant ids for the price lists
  const { data: variants } = await query.graph({
    entity: "variant",
    fields: ["id", "sku"],
  })
  const variantIdBySku = new Map(variants.map((v) => [v.sku, v.id]))
  const priceFor = (tier: "regular" | "special") =>
    CATALOG.flatMap((p) =>
      p.variants.map((v) => ({
        variant_id: variantIdBySku.get(v.sku)!,
        currency_code: "crc",
        amount: v[tier],
      })),
    )

  // ---- Tier price lists (native, override) ----------------------------------
  logger.info("Creating tier price lists (override + customer group rule)...")
  const { result: priceLists } = await createPriceListsWorkflow(container).run({
    input: {
      price_lists_data: [
        {
          title: "Precio cliente (REGULAR) — provisional",
          description:
            "Tier REGULAR de Pablo. Nombre comercial pendiente de confirmación.",
          status: PriceListStatus.ACTIVE,
          rules: { "customer.groups.id": [regularGroup.id] },
          prices: priceFor("regular"),
        },
        {
          title: "Precio especial (SPECIAL) — provisional",
          description:
            "Tier SPECIAL de Pablo. Nombre comercial pendiente de confirmación.",
          status: PriceListStatus.ACTIVE,
          rules: { "customer.groups.id": [specialGroup.id] },
          prices: priceFor("special"),
        },
      ],
    },
  })

  // The create workflow doesn't expose `type` (defaults to "sale"); tier
  // prices are replacements, not promotions, so flip them to "override".
  const pricingModule = container.resolve(Modules.PRICING)
  await pricingModule.updatePriceLists(
    priceLists.map((pl) => ({ id: pl.id, type: "override" as const })),
  )

  logger.info("Pablo produce seed complete:")
  logger.info(`  region:  ${region.id} (crc)`)
  logger.info(`  groups:  REGULAR=${regularGroup.id} SPECIAL=${specialGroup.id}`)
  logger.info(`  products: ${CATALOG.length}, variants: ${variants.length} total in db`)
}
