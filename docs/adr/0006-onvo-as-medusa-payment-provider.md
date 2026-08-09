---
status: accepted, implemented
date: 2026-08
---

# ADR 0006 — ONVO registered as a Medusa `AbstractPaymentProvider`

> **Status: implemented (2026-08-08).** `src/modules/onvo-payment` implements
> the full contract and registers as `pp_onvo_onvo` whenever `ONVO_SECRET_KEY`
> is set; without the key nothing registers and `pp_system_default` remains, so
> a fresh clone still boots with zero secrets. The `/hooks/onvo` route stays the
> single URL registered in the ONVO dashboard and now also hands each event to
> the provider, so Medusa's own `payment` records move with it. Covered by 28
> unit tests against a faked ONVO plus the webhook integration tests.
>
> **Not yet exercised against real ONVO traffic.** Every test fakes the
> provider's HTTP client. The sandbox round-trip is blocked on a working
> tunnel — see the webhook section of the root README.
>
> **Intent states were reconciled against ONVO's docs on 2026-08-09.** The
> first implementation guessed the lifecycle: it invented `requires_confirmation`
> and `failed`, and missed `requires_action` (3DS), which fell through to
> "pending" and would have left a card payment hanging with nothing for the
> storefront to prompt. The documented set is `requires_payment_method`,
> `requires_action`, `processing`, `succeeded`, `canceled`, plus
> `requires_capture` for manual-capture card intents. There is no `failed`
> state — a failed confirmation returns to `requires_payment_method`, and
> failure reaches us as the `payment-intent.failed` webhook event instead.
>
> All three items under "Open work" below are now done: refunds exist, the
> webhook validates the received amount, and the idempotency race is closed by
> claiming the ledger row before any side effect.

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

- ~~No refund code exists at all today, despite ADR-0003 relying on refunds for
  the exceptional case.~~ **DONE**: `refundPayment` refunds in minor units and
  keeps the intent id as the payment reference across repeated refunds.
- ~~The webhook does not validate the received amount against the expected one:
  an intent paid short would still mark the order `PAID`.~~ **DONE**: a
  mismatch parks the payment as `amount_mismatch`, never reaches `PAID`, and is
  acknowledged with 200 because retrying cannot fix it — it needs a human.
- ~~Webhook idempotency is check-then-insert without a transaction; two
  simultaneous deliveries can both pass the check.~~ **DONE**: the ledger row is
  now inserted *before* any side effect, and the unique index on `event_key`
  decides the winner. The claim is released if processing throws, so a genuine
  failure can still be retried instead of being swallowed as "already seen".

  Measured, not assumed: five simultaneous deliveries of one event against the
  old code produced **one 200 and four 500s**, each of the five having already
  marked the order PAID and run the capture before colliding on the ledger
  insert. ONVO retries 500s, so this compounded. The regression test fires the
  same five and asserts exactly one winner and one ledger row.
