---
status: accepted
date: 2026-08
---

# ADR 0010 — Tier customers order through the Admin, not the storefront

## Context

Three pricing tiers exist: **hogar** (household), **regular** and **especial**.

[ADR-0002](0002-pablo-price-integrity.md) built tier resolution as a storefront
concern: at order placement a subscriber reads the customer's group and freezes
the applied tier into order metadata. That assumed tier customers shop online.

They do not. Regular and especial customers are wholesale relationships: Pablo
takes their order directly and they **pay on 15–30 day credit**, not through a
payment gateway.

## Decision

For the MVP:

- **Only `hogar` pricing is exposed publicly.** The storefront sells at the
  variant's base CRC price, to guests.
- **Regular and especial orders are entered by hand from the Admin** by Pablo.
- **The price-list machinery is kept**, because it is what applies the right
  tier price to those manually entered orders.

## Consequences

- The customer-group → price-list mapping, the single-tier guard, and the
  applied-tier snapshot all stay. They are exercised through the Admin path
  rather than the storefront path.
- The applied-tier snapshot still matters: it records what a manually entered
  order was priced at, and moving a customer between tiers later must not
  rewrite history.
- **Credit terms (15–30 days) are not modelled anywhere.** There is no accounts
  receivable, no due date, no payment-terms field. Out of scope for the MVP —
  see `docs/business-decisions.md`.
- Tier customers never touch the payment flow of
  [ADR-0003](0003-pablo-onvo-charge-moment.md), so ONVO only ever handles
  hogar-tier storefront orders.
- Customer accounts stay out of scope; the storefront is guest-only.

## Revisit when

Pablo wants wholesale customers self-serving online. That would need customer
accounts, per-customer credit limits, and an invoice-rather-than-pay checkout
branch — a significantly larger scope than the MVP.
