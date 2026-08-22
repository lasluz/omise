---
status: accepted — BLOCKS PRODUCTION
date: 2026-08
---

# ADR 0012 — The IVA rate is a development fixture

> **BLOCKS PRODUCTION.** Charging the wrong VAT is a tax problem, not a bug.

## Context

The storefront displays IVA as a separate line, which is correct. What produces
that number is not.

`apps/commerce/src/scripts/seed-pablo-tax-fixture.ts` originally created a
**single flat 13% rate** applied uniformly to every product. Two problems:

1. **Nothing runs that script.** It is not part of `db:migrate` and not
   documented in the setup path. On a clean install there is no CR tax rate at
   all, so **IVA renders as ₡0** — verified against a fresh database. *Still
   true; still open below.*
2. A single global rate cannot express Costa Rican produce VAT at all.
   *Fixed — see the decision.*

## Decision

**VAT is a per-product bracket, never a global constant.** The rate itself is
stable — Costa Rica's IVA only moves if national law moves, confirmed with the
client 2026-08 — but *which* rate applies varies by product, so the system must
be able to charge 1% on some products and 13% on others **today, without a
migration**.

Implemented with native Medusa tax rates and rules — no custom field, no schema
change to reclassify a product:

| Bracket | Rate | Shape |
|---|---|---|
| Reduced (canasta básica) | **1%** | `is_default: true` on the CR tax region — anything unclassified inherits it |
| General | **13%** | Override rate carrying one `tax_rate_rule` per product (`reference: "product"`) |

Moving a product between brackets is adding or removing a rule. That is data,
not a deployment.

**1% is the working default while classification is pending**, marked
explicitly as a development value in
`apps/commerce/src/scripts/seed-pablo-tax-fixture.ts`. It is the conservative
direction: undercharging is recoverable, overcharging every customer is not.

**Verified live**: with Tomate assigned to the general bracket and Papa left on
the default, the same store computed 13% on one and 1% on the other
(₡1,500 → ₡195 IVA; ₡1,200 → ₡12 IVA). The rule was then removed — no product
is classified yet.

## The actual blocker: per-product VAT treatment

Costa Rica does not apply one rate to all food. Much of the **canasta básica
tributaria** — a large share of fresh fruit and vegetables — is taxed at 1%,
not 13%. Which bracket a product falls into is determined by its **CABYS code**.

The open question was never *"what is the rate"* but *"which of Pablo's products
are canasta básica"* — and, separately, whether this taxpayer may apply the
reduced rate at all.

## Two questions still open with the accountant

1. **Which products fall in the 1% bracket?** Per-product CABYS classification.
2. **Is the taxpayer registered and authorised to apply the reduced rate?**
   Eligibility for the canasta básica rate is not automatic from the product
   alone — it also depends on the taxpayer's registration and authorisation
   status. If the answer is no, everything goes to 13% regardless of CABYS, and
   the current 1% default is wrong in the other direction.

Both are the **client's accountant's responsibility**, not the developer's.
See `docs/business-decisions.md`.

## Required before production

- [ ] **Question 2 above — is this taxpayer authorised to apply the reduced
      rate?** Still open, still the accountant's. This is what keeps the record
      blocking: if the answer is no, all 178 products go to 13% and the current
      1% default is wrong in the other direction.
- [x] ~~Accountant answers question 1~~ — done 2026-08. He sent the per-product
      CABYS classification as a spreadsheet: 176 products, 85 at 1% and 91 at
      13%.
- [x] ~~Classify each product into its bracket~~ — done, but not the way this
      record imagined. `GENERAL_BRACKET_HANDLES` was a hand-maintained list that
      stayed empty, so nothing was ever classified. The brackets now come from
      the accountant's own codes, stored on `produce_classification` and turned
      into `tax_rate_rule` rows by `syncIvaBrackets`. Verified live: the same
      store charges 13% on espárragos and 1% on maíz amarillo.
      See [ADR-0016](0016-product-catalog-data-model.md).
- [x] ~~Wire tax seeding into the documented setup path~~ — done. The catalog
      import syncs the brackets, and `apps/commerce/README.md` documents the
      order. `seed-pablo-tax-fixture.ts` remains as a standalone entry point to
      the same sync.
- [ ] Decide whether prices display VAT-inclusive or VAT-exclusive (discovery
      Q7 — display only, does not affect the price snapshot).

**Two products carry no CABYS code at all** — fresa and culantro castilla, which
the client sells but the spreadsheet omits. They are seeded `is_incomplete` and
inherit the 1% default. No code was invented for them.

## Related

The minimum-order rule is computed on the pre-tax subtotal, so it is unaffected
by the rate — see [ADR-0013](0013-minimum-order-pre-tax.md).
