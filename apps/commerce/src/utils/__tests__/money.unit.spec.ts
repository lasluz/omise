import {
  assertCentimos,
  formatCentimosCrc,
  formatColonesDisplay,
  formatColonesEditing,
  MAX_CENTIMOS,
  parseColonesInput,
  toCentimos,
  toMedusaAmount,
} from "../money"

describe("toCentimos", () => {
  it("scales whole colones", () => {
    expect(toCentimos(2500)).toBe(250_000)
    expect(toCentimos(0)).toBe(0)
  })

  it("survives the float that a naive ×100 gets wrong", () => {
    // 1234.1 * 100 === 123409.99999999999 in IEEE 754. Math.trunc would
    // return 123409 and quietly lose a céntimo on a value the database
    // handed back intact.
    expect(1234.1 * 100).not.toBe(123_410)
    expect(toCentimos(1234.1)).toBe(123_410)
    expect(toCentimos(0.29)).toBe(29)
    expect(toCentimos(8.11)).toBe(811)
  })

  it("refuses a non-finite amount rather than producing NaN céntimos", () => {
    expect(() => toCentimos(NaN)).toThrow(RangeError)
    expect(() => toCentimos(Infinity)).toThrow(RangeError)
  })
})

describe("toMedusaAmount", () => {
  it("returns the major-unit value", () => {
    expect(toMedusaAmount(250_000)).toBe(2500)
    expect(toMedusaAmount(250_050)).toBe(2500.5)
  })

  it("round-trips every price the catalog is likely to hold", () => {
    for (let colones = 0; colones <= 100_000; colones += 7) {
      const centimos = colones * 100
      expect(toCentimos(toMedusaAmount(centimos))).toBe(centimos)
    }
  })

  it("refuses fractional céntimos — the caller did arithmetic it should not have", () => {
    expect(() => toMedusaAmount(2500.5)).toThrow(RangeError)
  })
})

describe("assertCentimos", () => {
  it("rejects anything that is not an integer", () => {
    expect(() => assertCentimos(1.5)).toThrow(RangeError)
    expect(() => assertCentimos(NaN)).toThrow(RangeError)
    expect(() => assertCentimos(0)).not.toThrow()
  })
})

describe("parseColonesInput — comma groups, period decimals (owner's choice)", () => {
  it("reads the amounts the owner described, exactly as he described them", () => {
    // From his own message: "si el escribe 10 colones, solo ve 10, si escribe
    // 100 solo ve 100, si escribe 1,000 ve 1,000, 10,000 / 100,000 y asi"
    expect(parseColonesInput("10")).toBe(1_000)
    expect(parseColonesInput("100")).toBe(10_000)
    expect(parseColonesInput("1,000")).toBe(100_000)
    expect(parseColonesInput("10,000")).toBe(1_000_000)
    expect(parseColonesInput("100,000")).toBe(10_000_000)
    expect(parseColonesInput("25,324.50")).toBe(2_532_450)
  })

  it("takes the period as decimals, not as thousands", () => {
    // The single most expensive thing this function gets right. Under the
    // Costa Rican convention "2.500" would be ₡2,500 — a thousandfold error.
    // The owner chose the other convention with both columns in front of him.
    expect(parseColonesInput("2.5")).toBe(250)
    expect(parseColonesInput("2.50")).toBe(250)
    expect(parseColonesInput("1234.99")).toBe(123_499)
  })

  it("tolerates a trailing zero past two decimals but not a real third digit", () => {
    expect(parseColonesInput("2.500")).toBe(250)
    expect(parseColonesInput("2.5000")).toBe(250)
    expect(parseColonesInput("2.505")).toBeNull()
  })

  it("tolerates the colón sign and grouping spaces", () => {
    expect(parseColonesInput("₡1,200")).toBe(120_000)
    expect(parseColonesInput(" ₡ 1 200 ")).toBe(120_000)
  })

  it("refuses a malformed thousands group rather than guessing", () => {
    // "2,50" is a broken group here. Reading it as ₡2.50 would teach the
    // owner a second, contradictory way to type decimals.
    expect(parseColonesInput("2,50")).toBeNull()
    expect(parseColonesInput("1,00,000")).toBeNull()
    expect(parseColonesInput(",500")).toBeNull()
    expect(parseColonesInput("1234,567")).toBeNull()
  })

  it("refuses junk, empties and multiple decimal points", () => {
    expect(parseColonesInput("")).toBeNull()
    expect(parseColonesInput("   ")).toBeNull()
    expect(parseColonesInput("abc")).toBeNull()
    expect(parseColonesInput("-500")).toBeNull()
    expect(parseColonesInput("2.5.0")).toBeNull()
  })

  it("refuses an amount past the ceiling", () => {
    expect(parseColonesInput("50,000,000")).toBe(MAX_CENTIMOS)
    expect(parseColonesInput("50,000,001")).toBeNull()
  })
})

describe("formatColonesDisplay — the cell at rest", () => {
  it("shows what the owner typed, with no padded decimals", () => {
    expect(formatColonesDisplay(1_000)).toBe("10")
    expect(formatColonesDisplay(10_000)).toBe("100")
    expect(formatColonesDisplay(100_000)).toBe("1,000")
    expect(formatColonesDisplay(1_000_000)).toBe("10,000")
    expect(formatColonesDisplay(10_000_000)).toBe("100,000")
  })

  it("keeps the decimals when the price actually has them", () => {
    expect(formatColonesDisplay(2_532_450)).toBe("25,324.50")
    expect(formatColonesDisplay(250_005)).toBe("2,500.05")
  })

  it("renders an absent price as an empty cell", () => {
    expect(formatColonesDisplay(null)).toBe("")
  })
})

describe("formatColonesEditing — the focused box", () => {
  it("drops the grouping so the caret survives typing", () => {
    expect(formatColonesEditing(10_000_000)).toBe("100000")
    expect(formatColonesEditing(2_532_450)).toBe("25324.50")
  })

  it("round-trips through the parser", () => {
    for (const centimos of [0, 1_000, 100_000, 2_532_450, 10_000_000]) {
      expect(parseColonesInput(formatColonesEditing(centimos))).toBe(centimos)
      expect(parseColonesInput(formatColonesDisplay(centimos))).toBe(centimos)
    }
  })
})

describe("formatCentimosCrc", () => {
  it("puts the colón sign on the owner's format", () => {
    expect(formatCentimosCrc(2_532_450)).toBe("₡25,324.50")
    expect(formatCentimosCrc(100_000)).toBe("₡1,000")
    expect(formatCentimosCrc(null)).toBe("—")
  })
})
