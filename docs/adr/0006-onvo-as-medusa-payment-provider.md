---
status: accepted, not implemented
date: 2026-08
---

# ADR 0006 — ONVO registered as a Medusa `AbstractPaymentProvider`

> **Status: accepted, NOT implemented.** The decision is settled; the code does
> not reflect it yet. Estimated 2–3 days. Until it lands, everything under
> "Consequences of not doing it" is the live behaviour of the system.

## Context

There is no official ONVO plugin for Medusa, so the integration is ours to
write. That leaves a choice about *where* it lives: inside Medusa's payment
contract, or beside it.

**What exists today** is beside it: a custom `onvo` module (intent ↔ order
mapping, webhook event ledger), a `fetch` helper that creates payment intents,
and a webhook route. No class extends `AbstractPaymentProvider`, and
`medusa-config.ts` registers only Stripe (env-gated) and `pp_system_default`.
Payment state lives in `order.metadata.payment_state`.

## Decision

ONVO is registered as a **native Medusa payment provider**, extending
`AbstractPaymentProvider` from `@medusajs/framework/utils`.

## Alternative considered

Keeping payments outside Medusa's model with custom logic — i.e. formalising
what the code does today. Rejected: it is cheap now and expensive forever.

## Consequences of not doing it

These are live defects until this ADR is implemented:

- Medusa's `payment_collection` / `payment` records are never captured, so
  **`order.payment_status` stays `not_paid` permanently**, even after ONVO
  confirms the money arrived.
- The Medusa Admin shows every order as unpaid. Any financial report produced
  from Medusa is wrong.
- Refunds, captures and reconciliation bypass Medusa entirely.
- Every future money-touching feature has to be built against two sources of
  truth.

## Consequences of doing it

- Requires implementing the full contract: payment sessions, `authorizePayment`,
  `capturePayment`, `refundPayment`, `cancelPayment`, `getPaymentStatus`,
  `getWebhookActionAndData`.
- The webhook remains the source of truth for payment state
  ([ADR-0003](0003-pablo-onvo-charge-moment.md)); the provider is how that
  truth reaches Medusa's own records rather than only order metadata.
- Amounts stay integers in minor units across the boundary
  (500000 = ₡5,000.00). There is exactly one conversion point.
- **Reusable for future Costa Rican clients** — the strongest secondary
  argument, given this repo is a white-label accelerator.

## Open work when implemented

- No refund code exists at all today, despite ADR-0003 relying on refunds for
  the exceptional case.
- The webhook does not validate the received amount against the expected one:
  an intent paid short would still mark the order `PAID`.
- Webhook idempotency is check-then-insert without a transaction; two
  simultaneous deliveries can both pass the check.
