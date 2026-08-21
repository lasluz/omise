/**
 * Derivation and validation rules for the client's CABYS product catalog.
 *
 * The spreadsheet gives three columns — code, official name, IVA rate. Every
 * other field the catalog needs (short name, handle, category, unit of sale)
 * is derived here, in one unit-tested place, and applied by
 * `src/scripts/import-cabys-catalog.ts`.
 *
 * Two rules govern this file:
 *
 *  1. **A CABYS code is text, never a number.** The codes carry leading zeros;
 *     one trip through `Number()` destroys them. Nothing here parses a code.
 *  2. **Nothing is invented.** Where the spreadsheet is silent the value is
 *     either a documented default (flagged for the owner to confirm) or null.
 *     We do not guess a CABYS code — that is the accountant's job (ADR-0012).
 */

export const PRODUCE_CATEGORIES = [
  "frutas",
  "verduras",
  "hierbas",
  "tuberculos",
  "hongos",
] as const
export type ProduceCategory = (typeof PRODUCE_CATEGORIES)[number]

/** ADR-0009's supported set. `kilo`, not `kg`, to match the existing seed. */
export const UNITS_OF_SALE = [
  "kilo",
  "unidad",
  "caja",
  "bandeja",
  "saco",
  "rollo",
  "malla",
] as const
export type UnitOfSale = (typeof UNITS_OF_SALE)[number]

/**
 * The two Costa Rican IVA brackets (ADR-0012). `null` means *unclassified*,
 * which is not the same as 1%: an unclassified product inherits the reduced
 * default because that is the conservative direction, but it still owes the
 * accountant an answer.
 */
export const TAX_BRACKETS = ["reduced", "general"] as const
export type TaxBracket = (typeof TAX_BRACKETS)[number]

/** The spreadsheet's IVA column, verbatim, mapped to a bracket. */
const BRACKET_BY_IVA: Record<string, TaxBracket> = {
  "0.01": "reduced",
  "0.13": "general",
}

/** Variant titles shown on cards, cart lines and steppers (ADR-0009). */
export const UNIT_LABELS: Record<UnitOfSale, string> = {
  kilo: "Kilo",
  unidad: "Unidad",
  caja: "Caja",
  bandeja: "Bandeja",
  saco: "Saco",
  rollo: "Rollo",
  malla: "Malla",
}

/** Spanish display labels — user-facing copy is Spanish (Costa Rica). */
export const CATEGORY_LABELS: Record<ProduceCategory, string> = {
  frutas: "Frutas",
  verduras: "Verduras",
  hierbas: "Hierbas",
  tuberculos: "Tubérculos",
  hongos: "Hongos",
}

/**
 * Category from the CABYS prefix, first match wins. CABYS follows the CPC
 * tree, so the prefix carries the classification and nothing has to be typed
 * by hand for 176 products.
 */
const CATEGORY_BY_PREFIX: ReadonlyArray<{ prefix: string; category: ProduceCategory }> = [
  { prefix: "0127", category: "hongos" }, // cultivated mushrooms
  { prefix: "0122", category: "frutas" }, // melons — CPC groups them with vegetables, the shop does not
  { prefix: "0165", category: "hierbas" }, // dried spices
  { prefix: "0169", category: "hierbas" }, // fresh aromatic herbs
  { prefix: "0193", category: "hierbas" }, // infusion herbs (menta, manzanilla, sábila)
  { prefix: "013", category: "frutas" },
  { prefix: "015", category: "tuberculos" },
  { prefix: "012", category: "verduras" },
  // 011x is cereals. Only `Maíz amarillo, en mazorca` appears, and produce is
  // where a customer would look for it — least-wrong bucket, flagged for review.
  { prefix: "011", category: "verduras" },
]

/** Default unit per category. Every one of these is a proposal, not a fact. */
export const DEFAULT_UNIT_BY_CATEGORY: Record<ProduceCategory, UnitOfSale> = {
  frutas: "kilo",
  verduras: "kilo",
  tuberculos: "kilo",
  hierbas: "rollo",
  hongos: "bandeja",
}

/** Products the client sells that the spreadsheet omits. No code is invented. */
export const CATALOG_ADDITIONS: ReadonlyArray<{
  display_name: string
  category: ProduceCategory
}> = [
  { display_name: "Fresa", category: "frutas" },
  { display_name: "Culantro castilla", category: "hierbas" },
]

export type SourceRecord = {
  row: number
  cabys_code: string | null
  cabys_name: string | null
  iva: string | null
}

export type CatalogEntry = {
  cabys_code: string | null
  cabys_name: string | null
  display_name: string
  handle: string
  category: ProduceCategory
  /** null = unclassified, inherits the reduced default and owes an answer. */
  tax_bracket: TaxBracket | null
  unit_of_sale: UnitOfSale
  pack_size: number | null
  pack_unit: UnitOfSale | null
  /** Missing something only the client or the accountant can supply. */
  is_incomplete: boolean
  /** The unit is a default we proposed; the owner has not confirmed it. */
  needs_unit_review: boolean
  source: "spreadsheet" | "manual"
  source_row: number | null
  /** Human-readable reasons this row needs a second look. */
  notes: string[]
}

export type CatalogProblem = {
  row: number | null
  reference: string
  message: string
}

const FRESHNESS_QUALIFIERS = /^(fresco|fresca|frescos|frescas|refrigerado|refrigerada|refrigerados|refrigeradas)\b/i

/**
 * Short catalog name from the official CABYS one:
 * "Tomate, fresco o refrigerado, n.c.p." -> "Tomate".
 *
 * Everything after the first comma is CABYS bookkeeping (freshness, n.c.p.,
 * organic exclusions), and parentheticals are synonyms for the accountant
 * rather than anything a customer reads.
 */
export function toDisplayName(officialName: string): string {
  return officialName
    .split(",")[0]!
    .replace(/\([^)]*\)/g, " ")
    .replace(/["“”]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * The distinguishing word for a name that would otherwise collide — the first
 * comma-segment that is not just a freshness qualifier. Dried chillies carry
 * the same short name as the fresh ones and are told apart by "seco".
 */
function qualifierFor(officialName: string): string | null {
  for (const segment of officialName.split(",").slice(1)) {
    const trimmed = segment.trim()
    if (!trimmed || FRESHNESS_QUALIFIERS.test(trimmed) || trimmed.startsWith("n.c.p")) continue
    return trimmed.split(/\s+/)[0]!.replace(/[.]$/, "")
  }
  return null
}

export function toHandle(displayName: string): string {
  return displayName
    .normalize("NFD")
    // Strip combining marks: NFD has already split "ñ" into n + tilde and
    // "á" into a + acute, so this leaves plain ASCII behind.
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
}

export function categoryForCabys(cabysCode: string): ProduceCategory | null {
  return CATEGORY_BY_PREFIX.find((rule) => cabysCode.startsWith(rule.prefix))?.category ?? null
}

export function bracketForIva(iva: string): TaxBracket | null {
  return BRACKET_BY_IVA[iva] ?? null
}

/**
 * Spreadsheet rows + the manual additions -> the full catalog to seed.
 *
 * Throws on anything it cannot derive honestly (an unknown CABYS prefix, an
 * IVA rate outside the two brackets, a name collision it cannot break). Silent
 * best-effort here would mean a mis-taxed or duplicated product in the client's
 * live catalog, so this fails loudly by design.
 */
export function buildCatalog(records: ReadonlyArray<SourceRecord>): CatalogEntry[] {
  const problems: CatalogProblem[] = []

  const fromSpreadsheet = records.map((record) => {
    const reference = record.cabys_code ?? `row ${record.row}`
    const notes: string[] = []

    if (!record.cabys_name?.trim()) {
      problems.push({ row: record.row, reference, message: "empty product name" })
    }
    if (!record.cabys_code) {
      problems.push({ row: record.row, reference, message: "empty CABYS code" })
    }

    const officialName = record.cabys_name ?? ""
    const category = record.cabys_code ? categoryForCabys(record.cabys_code) : null
    if (record.cabys_code && !category) {
      problems.push({
        row: record.row,
        reference,
        message: `CABYS prefix ${record.cabys_code.slice(0, 4)} matches no category rule`,
      })
    }
    const bracket = record.iva ? bracketForIva(record.iva) : null
    if (!bracket) {
      problems.push({
        row: record.row,
        reference,
        message: `IVA "${record.iva}" is neither 0.01 nor 0.13`,
      })
    }

    const resolvedCategory = category ?? "verduras"
    if (record.cabys_code?.startsWith("011")) {
      notes.push("CABYS 011x is cereals, not produce — category assigned by fallback")
    }
    if (record.cabys_code?.startsWith("0165")) {
      notes.push("dried spice, not a fresh herb — the default unit is likely wrong")
    }

    return {
      cabys_code: record.cabys_code,
      cabys_name: officialName,
      display_name: toDisplayName(officialName),
      handle: "", // assigned below, once collisions are known
      category: resolvedCategory,
      tax_bracket: bracket,
      unit_of_sale: DEFAULT_UNIT_BY_CATEGORY[resolvedCategory],
      pack_size: null,
      pack_unit: null,
      is_incomplete: false,
      needs_unit_review: true,
      source: "spreadsheet" as const,
      source_row: record.row,
      notes,
    }
  })

  // Break short-name collisions before handles are derived from them. Five
  // chillies exist twice in the file, fresh and dried, under one short name.
  const byDisplayName = new Map<string, typeof fromSpreadsheet>()
  for (const entry of fromSpreadsheet) {
    const bucket = byDisplayName.get(entry.display_name)
    if (bucket) bucket.push(entry)
    else byDisplayName.set(entry.display_name, [entry])
  }
  for (const [name, bucket] of byDisplayName) {
    if (bucket.length < 2) continue
    for (const entry of bucket) {
      const qualifier = qualifierFor(entry.cabys_name)
      if (!qualifier) continue
      entry.display_name = `${name} ${qualifier}`
      entry.notes.push(`short name disambiguated from "${name}" using the official name`)
    }
  }

  const additions = CATALOG_ADDITIONS.map((addition) => ({
    cabys_code: null,
    cabys_name: null,
    display_name: addition.display_name,
    handle: "",
    category: addition.category,
    // Unclassified: inherits the reduced default until the accountant rules.
    tax_bracket: null,
    unit_of_sale: DEFAULT_UNIT_BY_CATEGORY[addition.category],
    pack_size: null,
    pack_unit: null,
    is_incomplete: true,
    needs_unit_review: true,
    source: "manual" as const,
    source_row: null,
    notes: ["CABYS code pending from the accountant — never invent one"],
  }))

  const catalog: CatalogEntry[] = [...fromSpreadsheet, ...additions]
  for (const entry of catalog) entry.handle = toHandle(entry.display_name)

  problems.push(...findProblems(catalog))
  if (problems.length > 0) throw new CatalogValidationError(problems)

  return catalog
}

/**
 * Every invariant the import must not violate, checked over the whole catalog
 * so one run reports all offending rows instead of the first one.
 */
export function findProblems(catalog: ReadonlyArray<CatalogEntry>): CatalogProblem[] {
  const problems: CatalogProblem[] = []
  const seenCodes = new Map<string, CatalogEntry>()
  const seenHandles = new Map<string, CatalogEntry>()

  for (const entry of catalog) {
    const reference = entry.cabys_code ?? entry.handle ?? `row ${entry.source_row}`
    const at = (message: string) => problems.push({ row: entry.source_row, reference, message })

    if (entry.cabys_code === null) {
      if (!entry.is_incomplete) at("missing CABYS code but not flagged incomplete")
    } else if (!/^\d{13}$/.test(entry.cabys_code)) {
      at(`CABYS code "${entry.cabys_code}" is not 13 digits`)
    }

    if (!entry.display_name.trim()) at("empty display name")
    if (!PRODUCE_CATEGORIES.includes(entry.category)) at(`unknown category "${entry.category}"`)
    if (!UNITS_OF_SALE.includes(entry.unit_of_sale)) at(`unknown unit "${entry.unit_of_sale}"`)
    if (entry.tax_bracket !== null && !TAX_BRACKETS.includes(entry.tax_bracket)) {
      at(`unknown tax bracket "${entry.tax_bracket}"`)
    }
    if (entry.tax_bracket === null && !entry.is_incomplete) {
      at("unclassified for IVA but not flagged incomplete")
    }

    if (entry.pack_size !== null && (!Number.isInteger(entry.pack_size) || entry.pack_size <= 0)) {
      at(`pack_size "${entry.pack_size}" is not a positive integer`)
    }
    if (entry.pack_size !== null && entry.pack_unit === null) at("pack_size without pack_unit")
    if (entry.pack_unit !== null && entry.pack_size === null) at("pack_unit without pack_size")
    if (entry.pack_unit !== null && !UNITS_OF_SALE.includes(entry.pack_unit)) {
      at(`unknown pack_unit "${entry.pack_unit}"`)
    }

    if (entry.cabys_code !== null) {
      const clash = seenCodes.get(entry.cabys_code)
      if (clash) at(`duplicate CABYS code, already used by "${clash.display_name}"`)
      else seenCodes.set(entry.cabys_code, entry)
    }

    if (!entry.handle) {
      at("empty handle")
    } else {
      const clash = seenHandles.get(entry.handle)
      if (clash) at(`duplicate handle "${entry.handle}", already used by "${clash.display_name}"`)
      else seenHandles.set(entry.handle, entry)
    }
  }

  return problems
}

export class CatalogValidationError extends Error {
  readonly problems: CatalogProblem[]

  constructor(problems: CatalogProblem[]) {
    const detail = problems
      .map((p) => `  - ${p.row ? `row ${p.row}` : "manual"} [${p.reference}]: ${p.message}`)
      .join("\n")
    super(`CABYS catalog failed validation with ${problems.length} problem(s):\n${detail}`)
    this.name = "CatalogValidationError"
    this.problems = problems
  }
}
