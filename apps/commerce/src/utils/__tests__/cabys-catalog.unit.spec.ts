import {
  buildCatalog,
  bracketForIva,
  categoryForCabys,
  CatalogValidationError,
  toDisplayName,
  toHandle,
  type SourceRecord,
} from "../cabys-catalog"

import sourceFile from "../../../data/cabys-source.json"

const SOURCE = sourceFile.records as SourceRecord[]

/** A minimal valid row, so each test only states the field it is about. */
const row = (overrides: Partial<SourceRecord> = {}): SourceRecord => ({
  row: 4,
  cabys_code: "0123400029900",
  cabys_name: "Tomate, fresco o refrigerado, n.c.p.",
  iva: "0.01",
  ...overrides,
})

describe("toDisplayName", () => {
  it("keeps only the part before the first comma", () => {
    expect(toDisplayName("Tomate, fresco o refrigerado, n.c.p.")).toBe("Tomate")
    expect(toDisplayName("Maíz amarillo, en mazorca, seco, para consumo humano")).toBe(
      "Maíz amarillo",
    )
  })

  it("drops the accountant's parentheticals and quotes", () => {
    expect(toDisplayName("Coliflor (excepto orgánico), frescas o refrigeradas")).toBe("Coliflor")
    expect(toDisplayName("Camote (papa dulce) morado, fresco o refrigerado")).toBe("Camote morado")
    expect(toDisplayName('Lechuga "Boston", fresca o refrigerada')).toBe("Lechuga Boston")
  })
})

describe("toHandle", () => {
  it("strips accents and punctuation", () => {
    expect(toHandle("Maíz amarillo")).toBe("maiz-amarillo")
    expect(toHandle("Ñame")).toBe("name")
    expect(toHandle("Chile jalapeño seco")).toBe("chile-jalapeno-seco")
    expect(toHandle("Lechuga Boston")).toBe("lechuga-boston")
  })
})

describe("categoryForCabys", () => {
  it.each([
    ["0127001000100", "hongos"],
    ["0122100009900", "frutas"], // melons sit under vegetables in CPC
    ["0131200020100", "frutas"],
    ["0151002020100", "tuberculos"],
    ["0165200000100", "hierbas"],
    ["0193012010000", "hierbas"],
    ["0123400029900", "verduras"],
  ])("maps %s to %s", (code, expected) => {
    expect(categoryForCabys(code)).toBe(expected)
  })

  it("returns null for a prefix outside produce", () => {
    expect(categoryForCabys("9999999999999")).toBeNull()
  })
})

describe("bracketForIva", () => {
  it("maps only the two documented rates", () => {
    expect(bracketForIva("0.01")).toBe("reduced")
    expect(bracketForIva("0.13")).toBe("general")
    expect(bracketForIva("0.04")).toBeNull()
  })
})

describe("buildCatalog validation", () => {
  it("rejects a CABYS code that is not 13 digits", () => {
    expect(() => buildCatalog([row({ cabys_code: "012340002990" })])).toThrow(
      /not 13 digits/,
    )
  })

  it("rejects an IVA rate outside the two brackets", () => {
    expect(() => buildCatalog([row({ iva: "0.04" })])).toThrow(/neither 0.01 nor 0.13/)
  })

  it("rejects a duplicate CABYS code", () => {
    expect(() => buildCatalog([row(), row({ row: 5 })])).toThrow(/duplicate CABYS code/)
  })

  it("rejects an empty product name", () => {
    expect(() => buildCatalog([row({ cabys_name: "   " })])).toThrow(/empty product name/)
  })

  it("reports every offending row at once, not just the first", () => {
    try {
      buildCatalog([
        row({ row: 4, cabys_code: "123" }),
        row({ row: 5, cabys_code: "0121100000000", iva: "0.07" }),
      ])
      throw new Error("expected buildCatalog to throw")
    } catch (error) {
      expect(error).toBeInstanceOf(CatalogValidationError)
      const rows = (error as CatalogValidationError).problems.map((p) => p.row)
      expect(rows).toEqual(expect.arrayContaining([4, 5]))
    }
  })
})

describe("buildCatalog over the client's real spreadsheet", () => {
  const catalog = buildCatalog(SOURCE)

  it("seeds the 176 spreadsheet rows plus the 2 the client sells anyway", () => {
    expect(SOURCE).toHaveLength(176)
    expect(catalog).toHaveLength(178)
    expect(catalog.filter((e) => e.source === "manual").map((e) => e.display_name)).toEqual([
      "Fresa",
      "Culantro castilla",
    ])
  })

  it("keeps every CABYS code as 13-digit text, leading zeros intact", () => {
    const coded = catalog.filter((e) => e.cabys_code !== null)
    expect(coded).toHaveLength(176)
    for (const entry of coded) expect(entry.cabys_code).toMatch(/^\d{13}$/)
    expect(coded.every((e) => e.cabys_code!.startsWith("0"))).toBe(true)
  })

  it("splits the IVA brackets exactly as the spreadsheet does", () => {
    const count = (bracket: string | null) =>
      catalog.filter((e) => e.tax_bracket === bracket).length
    expect(count("reduced")).toBe(85)
    expect(count("general")).toBe(91)
    // The two additions are unclassified, not silently taxed at 1%.
    expect(count(null)).toBe(2)
  })

  it("assigns every product a category", () => {
    const byCategory = catalog.reduce<Record<string, number>>((acc, entry) => {
      acc[entry.category] = (acc[entry.category] ?? 0) + 1
      return acc
    }, {})
    expect(byCategory).toEqual({
      verduras: 71,
      frutas: 70,
      hierbas: 18,
      tuberculos: 14,
      hongos: 5,
    })
  })

  it("breaks the fresh/dried chilli name collisions", () => {
    const jalapenos = catalog.filter((e) => e.display_name.startsWith("Chile jalapeño"))
    // The fresh one keeps the plain name; only the dried one takes a qualifier,
    // which is both unambiguous and the better catalog copy.
    expect(jalapenos.map((e) => e.display_name).sort()).toEqual([
      "Chile jalapeño",
      "Chile jalapeño seco",
    ])
  })

  it("produces no duplicate handles", () => {
    const handles = catalog.map((e) => e.handle)
    expect(new Set(handles).size).toBe(handles.length)
  })

  it("marks only the two codeless products incomplete, and flags every unit for review", () => {
    expect(catalog.filter((e) => e.is_incomplete)).toHaveLength(2)
    expect(catalog.every((e) => e.needs_unit_review)).toBe(true)
    expect(catalog.every((e) => e.pack_size === null && e.pack_unit === null)).toBe(true)
  })
})
