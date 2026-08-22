---
status: accepted
date: 2026-08
---

# ADR 0016 — Catalog data model: Medusa owns the product, one table owns the classification

## Context

The client sent his real catalog as a spreadsheet: 176 rows of CABYS code,
official CABYS name, and IVA rate (1% or 13%). Two products he sells are
missing from it — fresa and culantro castilla — because the accountant has not
issued their codes yet.

The catalog needs more per product than the spreadsheet carries: a short name
for the storefront, a category, a unit of sale, an availability toggle, an
archive flag, and a price. The obvious shape — one flat product table with all
of it as columns — conflicts with two accepted records:

- [ADR-0009](0009-units-of-sale-as-variants.md) makes the unit of sale a
  **variant**, because tomato sells by the kilo *and* by the tray at the same
  time, and per-tier prices hang off the variant
  ([ADR-0002](0002-pablo-price-integrity.md)).
- [ADR-0012](0012-iva-rate-is-a-development-fixture.md) makes VAT a **native
  Medusa tax rate with per-product rules**, explicitly *"no custom field, no
  schema change to reclassify a product"*.

The second conflict is not a documentation nicety. Medusa's tax engine computes
a cart's IVA from tax rates and rules. A `tax_rate` column on a product table
of ours is not read by anything: the cart would keep charging the region
default while the column said otherwise, and the discrepancy would surface as a
tax problem rather than a bug.

## Decision

**Medusa keeps everything Medusa already owns. One new table holds only what
Medusa has no home for.**

| Field | Where it lives |
|---|---|
| short catalog name | `product.title` |
| category | `product_category` (frutas, verduras, hierbas, tubérculos, hongos) |
| unit of sale, pack size/unit | `produce_presentation`, linked to the **variant** |
| price | variant price — **absent** at seed time |
| official CABYS name, code, IVA bracket, availability, archive | `produce_classification`, linked to the **product** |

Both tables live in a `produce-catalog` module joined by module links, so the
core product tables are never patched — the same pattern as `made-to-order`.

Three consequences worth stating outright:

**The bracket is a classification, not a rate.** `produce_classification.tax_bracket`
records *which* bracket the CABYS code puts a product in. How much that bracket
costs stays in the Medusa tax rate. `syncIvaBrackets` turns the classification
into `tax_rate_rule` rows, so the accountant's spreadsheet column reaches an
actual cart total. Verified live: with the catalog loaded, the same store
charges 13% on espárragos and 1% on maíz amarillo.

**A CABYS code is text, and may be null.** Every code starts with a zero, so it
is stored as text and never parsed — a single trip through `Number()` destroys
it. A database CHECK enforces "null or exactly 13 digits". Null means *the
accountant has not issued this code yet*, and it is why fresa and culantro
castilla are seeded `is_incomplete` rather than with an invented code. Guessing
a CABYS code would be guessing a tax treatment.

**Products are seeded `draft`, with no price row at all.** A product with no
price must not appear in the public catalog, and `draft` gets that from
Medusa's own Store API rather than from storefront code remembering to filter.
Pricing a product is what publishes it. The Admin still shows drafts, which is
where the owner completes them.

## Units of sale are defaults, and every one is flagged

The spreadsheet has no unit column. Each product is seeded with a default by
category — kilo for frutas, verduras and tubérculos; rollo for hierbas; bandeja
for hongos — and **all 178 carry `needs_unit_review = true`** until the owner
confirms them. This does not resolve ADR-0009's open question; it makes the
open question visible per product instead of blocking the load.

Two groups are known to be wrong and are flagged individually in
`import_notes`: maíz amarillo is a cereal (CABYS 011x) filed under verduras for
lack of a better bucket, and the five dried chillies (CABYS 0165) are a spice,
not a fresh herb, so "rollo" is certainly not how they are sold.

## Re-import must not overwrite the owner

The import is keyed on CABYS code, then handle. On a second run it refreshes
only what the spreadsheet owns — official name, bracket, category — and leaves
the owner's work alone: title, price, availability, confirmed unit. It also
never blanks a CABYS code that arrived later through the Admin. An import that
destroyed a week of the client's edits would be worse than one that never ran.

## Alternatives considered

- **A flat product table with `tax_rate`, `unit_of_sale`, `price` as columns** —
  rejected: it duplicates what Medusa owns, breaks price integrity
  (ADR-0002) and cart tax, and its `tax_rate` column would not be what
  customers are actually charged.
- **Everything in `product.metadata`** — rejected: no constraints, no unique
  index, no type. The 13-digit rule could not be enforced, and a wrong CABYS
  code is a tax problem.
- **Committing the .xlsx and parsing at import time** — rejected: a binary is
  not reviewable in a diff, and it would add an Excel dependency to a commerce
  backend for a one-off. A dependency-free transcriber writes
  `data/cabys-source.json`, which is what the repo carries.

## Consequences

- ADR-0012's first open question is answered with data: 85 products at 1%, 91
  at 13%, 2 unclassified. Its second — whether this taxpayer may apply the
  reduced rate at all — is untouched and still blocks production.
- Two products already existed from the development seed with several variants
  each (tomate, papa). The import attaches their classification and leaves
  their units and prices alone, reporting them as warnings rather than guessing
  which enum their existing variants map to.
- The catalog is loaded but not sellable: 176 of 178 products have no price.
  Making it obvious in the Admin which ones are missing a price or a unit is
  deliberately a separate change.

## Related

[ADR-0002](0002-pablo-price-integrity.md) ·
[ADR-0004](0004-stock-model-not-order-cycles.md) ·
[ADR-0009](0009-units-of-sale-as-variants.md) ·
[ADR-0012](0012-iva-rate-is-a-development-fixture.md)
