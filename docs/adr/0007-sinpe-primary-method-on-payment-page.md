---
status: accepted; location amended by 0015
date: 2026-08
---

> **Amended by [ADR-0015](0015-pay-at-checkout-two-state-orders.md).** The
> decision — SINPE Móvil visually dominant and preselected, card secondary —
> **stands unchanged**: it was argued from cost and visual hierarchy, not from
> where the chooser lives.
>
> **Only the location moved.** The chooser is now at **checkout**, because that
> is where money is taken. Every sentence below saying "never at checkout" is
> inverted, and the "Correction" section at the end is itself now wrong: the
> earlier documents that put the chooser at checkout had the right instinct,
> and were wrong only against the approve-first flow that no longer exists.

# ADR 0007 — SINPE Móvil is the primary method, chosen on the payment page

## Context

~76% of Costa Rican adults use SINPE Móvil. On a ₡25,000 order, card costs
roughly 3× what SINPE costs, and the difference is the merchant's margin.

A previous version of the decision log placed the method chooser **at
checkout**. That contradicts [ADR-0003](0003-pablo-onvo-charge-moment.md),
where checkout takes no money at all: the order is submitted for review, and
payment happens after Pablo approves it.

## Decision

SINPE Móvil is **visually dominant and preselected**; card is the secondary
option.

That choice is presented on the **payment page**
([ADR-0008](0008-payment-page-route-and-token.md)), reached after approval —
**never at checkout**. Checkout has no payment method selector and no charge.

## Rationale

Visual hierarchy moves volume toward the cheaper method without removing
customer choice. Nobody is denied a card; the default just costs the business
less.

## Consequences

- **SINPE is asynchronous.** Confirmation arrives out of band, so the order
  needs an intermediate awaiting-payment state with a timeout — `PAYMENT_PENDING`,
  driven by the `payment-intent.deferred` webhook event.
- **Partial capture works on card only.** ONVO's own docs: *"Manual capture is
  only available for card payments in 100% API integrations."* This is the
  constraint that produced the approve-then-pay flow in ADR-0003.
- The `mobile-transfer.received` webhook event is documented by ONVO and is
  **not handled yet**.
- The deferred/SINPE path has **no test coverage** today.

## Correction

`docs/decisions.md` and `AGENTS.md` both implied method selection at checkout.
ADR-0003 wins; both have been corrected.
