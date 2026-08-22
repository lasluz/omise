/**
 * The céntimo boundary.
 *
 * Two representations of colones exist in this codebase and they must never be
 * confused:
 *
 *  - **Céntimos, integer.** Everything we own — admin UI state, request and
 *    response bodies, validation, comparisons. AGENTS.md rule 9: money is
 *    integers. No float ever crosses the network or sits in React state.
 *  - **Colones, decimal.** What Medusa v2 stores in a price row's `amount`
 *    (a BigNumber in the currency's major unit). That format is Medusa's, not
 *    ours, and the storefront reads those rows directly.
 *
 * Conversion happens in exactly two functions, at the persistence edge, which
 * is the same discipline `modules/onvo-payment/client.ts` applies in reverse
 * when it scales a major amount up for ONVO's API.
 */

const CENTIMOS_PER_COLON = 100

/**
 * Separator convention, CONFIRMED BY THE OWNER (2026-08-22): **`,` groups
 * thousands and `.` marks decimals** — `25,324.50`.
 *
 * Recording this because it is not the Costa Rican convention and a future
 * reader will assume it is: es-CR writes ₡25.324,50. The owner was shown both
 * columns side by side and chose this one, so this is the deliberate answer,
 * not an oversight. Do not "fix" it without asking him again — flipping it
 * silently turns every ₡1,000 price into ₡1.
 */
const GROUP_SEPARATOR = ","
const DECIMAL_SEPARATOR = "."

/**
 * Largest amount this system will accept, in céntimos: ₡50 000 000. Matches
 * the ceiling the existing price route already enforces. A produce price is
 * four digits; anything near this is a typo with an extra keyboard row on it.
 */
export const MAX_CENTIMOS = 50_000_000 * CENTIMOS_PER_COLON

/**
 * Medusa's decimal colones -> our integer céntimos.
 *
 * `Math.round` is not decoration. `amount * 100` in binary floating point
 * lands just under the integer (1234.1 * 100 = 123409.99999999999), and
 * `Math.trunc` there would silently drop a céntimo on values that came back
 * from the database perfectly intact.
 */
export function toCentimos(medusaAmount: number): number {
  if (!Number.isFinite(medusaAmount)) {
    throw new RangeError(`Not a finite amount: ${medusaAmount}`)
  }
  return Math.round(medusaAmount * CENTIMOS_PER_COLON)
}

/**
 * Our integer céntimos -> the decimal colones Medusa stores.
 *
 * The result may be fractional (250050 -> 2500.5) and that is correct: it is
 * the major-unit value of the same money. Callers must not do arithmetic on
 * what comes out — compute in céntimos, convert once, write.
 */
export function toMedusaAmount(centimos: number): number {
  assertCentimos(centimos)
  return centimos / CENTIMOS_PER_COLON
}

/** Guard for anything entering the céntimo side, including request bodies. */
export function assertCentimos(value: number): asserts value is number {
  if (!Number.isInteger(value)) {
    throw new RangeError(`Céntimos must be an integer, got ${value}`)
  }
}

/** Insert a group separator every three digits, right to left. */
function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, GROUP_SEPARATOR)
}

/**
 * Parse what the owner typed into céntimos.
 *
 *   "10"         ->      1 000 céntimos  (₡10)
 *   "1,000"      ->    100 000 céntimos  (₡1,000)
 *   "25,324.50"  ->  2 532 450 céntimos
 *   "2.5"        ->        250 céntimos  (₡2.50)
 *   "₡ 1 200"    ->    120 000 céntimos
 *
 * Returns `null` for anything it cannot read with certainty. The caller turns
 * that into a message; this function never guesses, because a guess here is a
 * wrong price on the storefront.
 */
export function parseColonesInput(raw: string): number | null {
  const trimmed = raw.trim().replace(/^₡/, "").trim()
  if (trimmed === "") return null

  // Spaces group thousands on Costa Rican invoices; strip them like any group
  // separator. Everything left must be digits and the two separators.
  const cleaned = trimmed.replace(/\s/g, "")
  if (!/^[\d.,]+$/.test(cleaned)) return null
  if ((cleaned.match(/\./g) ?? []).length > 1) return null

  const [whole, decimals = ""] = cleaned.split(DECIMAL_SEPARATOR)

  // Group separators must sit in real group positions. Rejecting "2,50"
  // rather than reading it as ₡2.50 is deliberate: under this convention it
  // is a malformed thousands group, and silently accepting it would teach the
  // owner a second, contradictory way to type decimals.
  const groups = whole!.split(GROUP_SEPARATOR)
  if (groups.length > 1) {
    if (groups[0] === "" || groups[0]!.length > 3) return null
    if (groups.slice(1).some((g) => g.length !== 3)) return null
  }
  const digits = groups.join("")
  if (digits === "" || !/^\d+$/.test(digits)) return null

  let centimoPart = ""
  if (decimals !== "") {
    if (!/^\d+$/.test(decimals)) return null
    // Past two decimals only zeros are tolerated, so "2.500" reads as ₡2.50
    // (a harmless trailing zero) while "2.505" is refused as a real céntimo
    // this currency cannot hold.
    if (decimals.length > 2 && !/^0+$/.test(decimals.slice(2))) return null
    centimoPart = decimals.slice(0, 2).padEnd(2, "0")
  } else {
    centimoPart = "00"
  }

  const centimos = Number(digits) * CENTIMOS_PER_COLON + Number(centimoPart)
  if (!Number.isSafeInteger(centimos) || centimos > MAX_CENTIMOS) return null
  return centimos
}

/**
 * Céntimos -> what the owner reads in a cell at rest: grouped, and with the
 * decimals dropped when the price is whole colones.
 *
 * Dropping ".00" is his explicit instruction: type 10 and see `10`, not
 * `10.00`. A column of padded zeros on 178 rows is noise he reads past on
 * every one of them.
 */
export function formatColonesDisplay(centimos: number | null): string {
  if (centimos === null) return ""
  assertCentimos(centimos)
  const whole = Math.trunc(centimos / CENTIMOS_PER_COLON)
  const rest = centimos % CENTIMOS_PER_COLON
  const grouped = group(String(whole))
  return rest === 0
    ? grouped
    : `${grouped}${DECIMAL_SEPARATOR}${String(rest).padStart(2, "0")}`
}

/**
 * Céntimos -> the text seeded into a focused edit box: **ungrouped**.
 *
 * Grouping while the caret is in the field reflows the text under it on every
 * keystroke, and this box gets 178 rows of typing during the initial load. The
 * cell shows `formatColonesDisplay` at rest and swaps to this on focus, so the
 * owner still reads `25,324.50` everywhere he is not actively typing.
 */
export function formatColonesEditing(centimos: number | null): string {
  if (centimos === null) return ""
  assertCentimos(centimos)
  const whole = Math.trunc(centimos / CENTIMOS_PER_COLON)
  const rest = centimos % CENTIMOS_PER_COLON
  return rest === 0
    ? String(whole)
    : `${whole}${DECIMAL_SEPARATOR}${String(rest).padStart(2, "0")}`
}

/** Céntimos -> a colón amount with the sign, for read-only rendering. */
export function formatCentimosCrc(centimos: number | null): string {
  return centimos === null ? "—" : `₡${formatColonesDisplay(centimos)}`
}
