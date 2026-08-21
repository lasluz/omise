import { model } from "@medusajs/framework/utils"

import { PRODUCE_CATEGORIES, TAX_BRACKETS } from "../../../utils/cabys-catalog"

/**
 * The client's fiscal and merchandising classification for one product,
 * linked 1:1 to a core Product (src/links/produce-classification.ts). The
 * core product table is never patched — same upgrade-safe pattern as
 * made-to-order.
 *
 * What is NOT here is deliberate: name, price, availability of a variant and
 * VAT *amount* all stay in Medusa, which owns carts, tax and price history.
 * This table holds only what Medusa has no home for.
 */
export const ProduceClassification = model
  .define("produce_classification", {
    id: model.id().primaryKey(),

    /**
     * 13-digit CABYS code as TEXT. Never a number: every code starts with a
     * zero and `Number()` would eat it. Nullable because two products the
     * client sells are still waiting on a code from the accountant, and
     * inventing one would be inventing a tax treatment.
     */
    cabys_code: model.text().nullable(),

    /** The official CABYS description, kept verbatim for future invoicing. */
    cabys_name: model.text().nullable(),

    /**
     * Which IVA bracket the code puts this product in (ADR-0012). The rate
     * itself lives in the Medusa tax rate, not here — this column says which
     * bracket, the tax module says how much, so there is exactly one number.
     * null = unclassified, inherits the reduced default and owes an answer.
     */
    tax_bracket: model.enum([...TAX_BRACKETS]).nullable(),

    category: model.enum([...PRODUCE_CATEGORIES]),

    /** ADR-0004: an on/off switch, never a unit count. */
    is_available: model.boolean().default(true),

    /** Retires a product from the catalog without deleting order history. */
    is_archived: model.boolean().default(false),

    /** Missing something only the client or the accountant can supply. */
    is_incomplete: model.boolean().default(false),

    /** The unit of sale is a default we proposed; the owner has not confirmed it. */
    needs_unit_review: model.boolean().default(true),

    /** Where the row came from, so a re-import can tell the two apart. */
    source: model.enum(["spreadsheet", "manual"]).default("spreadsheet"),

    /** Spreadsheet row number, for tracing a value back to the client's file. */
    source_row: model.number().nullable(),

    /** Reasons this row needs a second look, surfaced in the import report. */
    import_notes: model.json().nullable(),
  })
  .indexes([
    {
      on: ["cabys_code"],
      unique: true,
      where: "cabys_code IS NOT NULL AND deleted_at IS NULL",
    },
  ])
