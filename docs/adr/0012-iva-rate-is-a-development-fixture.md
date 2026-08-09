---
status: accepted — BLOCKS PRODUCTION
date: 2026-08
---

# ADR 0012 — The IVA rate is a development fixture

> **BLOCKS PRODUCTION.** Charging the wrong VAT is a tax problem, not a bug.

## Context

The storefront displays IVA as a separate line, which is correct. What produces
that number is not.

`apps/commerce/src/scripts/seed-pablo-tax-fixture.ts` creates a **single flat
13% rate**, explicitly labelled *"FIXTURE desarrollo — tasa por confirmar con
contador"*. Two further problems:

1. **Nothing runs that script.** It is not part of `db:migrate` and not
   documented in the setup path. On a clean install there is no CR tax rate at
   all, so **IVA renders as ₡0** — verified against a fresh database.
2. The 13% is applied uniformly to every product.

## Decision

The rate is treated as **stable**: Costa Rica's general IVA does not fluctuate,
and it only changes if national law changes. Client confirmation on this point
is recorded (2026-08).

The fixture is nonetheless **not production-ready**, for a different reason
than rate volatility.

## The actual blocker: per-product VAT treatment

Costa Rica does not apply one rate to all food. Much of the **canasta básica
tributaria** — which covers a large share of fresh fruit and vegetables — is
taxed at **1%**, not 13%. Which bracket a given product falls into is
determined by its **CABYS code**.

So the open question is not *"what is the rate"* but *"which of Pablo's
products are canasta básica"*. Today the system charges 13% on everything,
which is very likely **overcharging on most of the catalog**.

## Required before production

- [ ] The client's accountant classifies each product by CABYS code.
- [ ] Confirm the resulting VAT bracket per product (1% vs 13% vs exempt).
- [ ] Replace the fixture with real per-product tax rules and wire tax seeding
      into the documented setup path.
- [ ] Decide whether prices are shown VAT-inclusive or VAT-exclusive
      (discovery Q7 — affects display only, not the price snapshot).

CABYS classification is the **client's accountant's responsibility**, not the
developer's. See `docs/business-decisions.md`.

## Related

The minimum-order rule is computed on the pre-tax subtotal, so it is unaffected
by the rate — see [ADR-0013](0013-minimum-order-pre-tax.md).
