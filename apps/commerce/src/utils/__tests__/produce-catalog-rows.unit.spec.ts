import {
  BLOCKER_LABELS,
  countCatalog,
  publishBlockers,
  rateForBracket,
  TIER_LABELS,
  type ProductAdminRow,
  type TierPrices,
} from "../produce-catalog-rows"

const prices = (overrides: Partial<TierPrices> = {}): TierPrices => ({
  HOUSEHOLD: 120_000,
  REGULAR: 100_000,
  SPECIAL: 85_000,
  ...overrides,
})

/** A complete, publishable row. Each test states only what it is about. */
const row = (overrides: Partial<ProductAdminRow> = {}): ProductAdminRow => {
  const base: ProductAdminRow = {
    product_id: "prod_1",
    variant_id: "variant_1",
    title: "Tomate",
    handle: "tomate",
    variant_title: "Kilo",
    sku: "TOMATE-KILO",
    category: "verduras",
    category_label: "Verduras",
    unit_of_sale: "kilo",
    unit_label: "Kilo",
    needs_unit_review: false,
    prices: prices(),
    cabys_code: "0123400029900",
    cabys_name: "Tomate, fresco",
    tax_bracket: "general",
    tax_rate: 13,
    is_available: true,
    is_archived: false,
    status: "published",
    blockers: [],
    missing_tiers: [],
    ...overrides,
  }
  return {
    ...base,
    blockers: publishBlockers(base),
    missing_tiers: (["REGULAR", "SPECIAL"] as const).filter(
      (tier) => base.prices[tier] === null,
    ),
  }
}

describe("rateForBracket", () => {
  it("maps the two brackets to their fixture rates", () => {
    expect(rateForBracket("general")).toBe(13)
    expect(rateForBracket("reduced")).toBe(1)
  })

  it("gives an unclassified product the reduced rate", () => {
    // ADR-0012: unclassified inherits the reduced default because that is the
    // conservative direction — it still owes the accountant an answer.
    expect(rateForBracket(null)).toBe(1)
  })
})

describe("publishBlockers", () => {
  it("clears a product that has everything", () => {
    expect(
      publishBlockers({
        prices: prices(),
        unit_of_sale: "kilo",
        cabys_code: "0123400029900",
      }),
    ).toEqual([])
  })

  it("blocks on a missing casas price, which is what the public pays", () => {
    expect(
      publishBlockers({
        prices: prices({ HOUSEHOLD: null }),
        unit_of_sale: "kilo",
        cabys_code: "0123400029900",
      }),
    ).toEqual(["sin_precio"])
  })

  it("does NOT block on a missing wholesale tier", () => {
    // Clientes and Crédito are quoted off the storefront. A product with only
    // a casas price is sellable to the public and must be publishable.
    expect(
      publishBlockers({
        prices: prices({ REGULAR: null, SPECIAL: null }),
        unit_of_sale: "kilo",
        cabys_code: "0123400029900",
      }),
    ).toEqual([])
  })

  it("blocks on a missing unit of sale", () => {
    expect(
      publishBlockers({ prices: prices(), unit_of_sale: null, cabys_code: "01" }),
    ).toEqual(["sin_unidad"])
  })

  it("blocks the two products the accountant still owes a code", () => {
    // Fresa and Culantro castilla. Publishing without a CABYS code would put
    // a product on sale under a tax bracket nobody chose (ADR-0012).
    expect(
      publishBlockers({ prices: prices(), unit_of_sale: "bandeja", cabys_code: null }),
    ).toEqual(["sin_cabys"])
  })

  it("reports every reason at once, so the owner fixes them in one pass", () => {
    expect(
      publishBlockers({
        prices: prices({ HOUSEHOLD: null }),
        unit_of_sale: null,
        cabys_code: null,
      }),
    ).toEqual(["sin_precio", "sin_unidad", "sin_cabys"])
  })

  it("names every blocker in Spanish", () => {
    for (const blocker of ["sin_precio", "sin_unidad", "sin_cabys"] as const) {
      expect(BLOCKER_LABELS[blocker]).toBeTruthy()
    }
  })
})

describe("countCatalog", () => {
  it("counts the catalog as seeded: everything drafted, nothing priced", () => {
    const rows = [
      ...Array.from({ length: 176 }, (_, i) =>
        row({
          variant_id: `v${i}`,
          product_id: `prod_${i}`,
          prices: prices({ HOUSEHOLD: null, REGULAR: null, SPECIAL: null }),
          status: "draft",
        }),
      ),
      // Fresa and Culantro castilla: no CABYS code either.
      row({
        variant_id: "fresa",
        product_id: "prod_fresa",
        cabys_code: null,
        prices: prices({ HOUSEHOLD: null }),
        status: "draft",
      }),
      row({
        variant_id: "culantro",
        product_id: "prod_culantro",
        cabys_code: null,
        prices: prices({ HOUSEHOLD: null }),
        status: "draft",
      }),
    ]
    const counts = countCatalog(rows)
    expect(counts.total).toBe(178)
    expect(counts.products).toBe(178)
    expect(counts.published).toBe(0)
    expect(counts.incomplete).toBe(178)
    expect(counts.without_price).toBe(178)
    expect(counts.without_cabys).toBe(2)
  })

  it("keeps archived rows out of every live figure", () => {
    const counts = countCatalog([
      row(),
      row({
        variant_id: "v2",
        product_id: "prod_2",
        is_archived: true,
        prices: prices({ HOUSEHOLD: null }),
      }),
    ])
    expect(counts.total).toBe(1)
    expect(counts.archived).toBe(1)
    // The archived row has no price, but it must not inflate the backlog the
    // owner is working through.
    expect(counts.without_price).toBe(0)
    expect(counts.incomplete).toBe(0)
  })

  it("reports a publishable product that is still missing a wholesale price", () => {
    const counts = countCatalog([
      row({ prices: prices({ SPECIAL: null }) }),
      row({ variant_id: "v2", product_id: "prod_2" }),
    ])
    expect(counts.incomplete).toBe(0)
    expect(counts.missing_tier_price).toBe(1)
  })
})

describe("countCatalog — presentations vs products", () => {
  it("counts rows and distinct products separately", () => {
    // Papa really is one product with two presentations in the client's
    // database. Reporting 2 productos there would contradict what the owner
    // counts on his own shelf.
    const counts = countCatalog([
      row({ variant_id: "papa_kilo", product_id: "prod_papa", title: "Papa" }),
      row({ variant_id: "papa_saco", product_id: "prod_papa", title: "Papa" }),
      row({ variant_id: "tomate_kilo", product_id: "prod_tomate", title: "Tomate" }),
    ])
    expect(counts.total).toBe(3)
    expect(counts.products).toBe(2)
  })
})

describe("tier labels", () => {
  it("uses the owner's own words for the three customer groups", () => {
    expect(TIER_LABELS.HOUSEHOLD).toBe("Casas")
    expect(TIER_LABELS.REGULAR).toBe("Clientes")
    expect(TIER_LABELS.SPECIAL).toBe("Crédito")
  })
})
