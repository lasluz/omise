/**
 * Presentation helpers shared by the admin screens.
 *
 * Money formatting is NOT here — it lives in `utils/money.ts` with the
 * céntimo conversion, so the separator convention the owner chose is stated
 * in exactly one file. Re-exported below for convenience.
 *
 * Extracted from `routes/precios/page.tsx`, which grew the date and search
 * helpers first. That screen still carries its own copies; switching it over
 * is a mechanical follow-up that does not belong in this task's diff
 * (AGENTS.md rule 5).
 */

export {
  formatCentimosCrc,
  formatColonesDisplay,
  formatColonesEditing,
  parseColonesInput,
} from "../../utils/money"

export const formatDate = (iso: string): string =>
  new Intl.DateTimeFormat("es-CR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso))

/**
 * Accent- and case-insensitive text for searching. The owner types "brocoli"
 * and expects to find "Brócoli"; on a 178-row catalog that is the difference
 * between the search box working and not.
 */
export function normalize(text: string): string {
  // ̀-ͯ is the combining-diacritics block, written as escapes on
  // purpose: the Precios copy carries the literal marks inline, where an
  // editor or a re-encode can eat them and silently break accented search.
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
}
