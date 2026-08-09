---
status: superseded by 0015
date: 2026-08
---

> # ⛔ SUPERSEDED by [ADR-0015](0015-pay-at-checkout-two-state-orders.md)
>
> **The charge moment and the state model below are no longer the design.** The
> client rejected approve-then-pay on review: an online store whose owner must
> approve every order defeats the point. Payment now happens **at checkout**,
> and orders have two states — `PENDING → DELIVERED`. The approval step,
> `PREPARING` and `OUT_FOR_DELIVERY` are gone.
>
> **What survives from this document**, and is still authoritative:
> - The payment state axis (`NOT_STARTED → PAYMENT_PENDING → PAID | FAILED`).
> - **The webhook is the only thing that confirms payment**, never the browser.
> - The catalogue of confirmed ONVO capabilities and constraints under
>   "Confirmed ONVO capabilities" — those are facts about the provider, not
>   decisions, though see ADR-0006 for the intent lifecycle as later reconciled
>   against ONVO's docs.
>
> Everything below about approval, option B, and the resulting operational
> states is kept for the record only.

> **Amendment (2026-08 reconciliation).** Three points that used to live in
> other documents and contradicted each other:
>
> - **Payment method selection (SINPE preselected, card secondary) happens on
>   the payment page, NOT at checkout.** Checkout takes no money and offers no
>   methods. Detail in [ADR-0007](0007-sinpe-primary-method-on-payment-page.md).
> - **The payment page route is `/pedido/:token/pagar`**, with an opaque
>   256-bit token — never the order id, which is enumerable. Mentions of
>   `/pedido/:id/pagar` below are superseded.
> - **The token's full lifecycle is specified in
>   [ADR-0008](0008-payment-page-route-and-token.md)**: 72-hour expiry,
>   invalidation on payment confirmation, Pablo regenerating from the Admin
>   with only one live link at a time, the data-leak-free expired page, and
>   exactly which order fields the payment page may render. It lives there
>   rather than here to keep one decision in one file.
>
> **Sandbox credentials are no longer blocked.** The "reported blocker" section
> at the end is superseded: development uses the *developer's* sandbox keys,
> and the flow is re-tested against the client's keys before go-live — see
> [ADR-0005](0005-payment-gateway-onvo.md).

> **Implementation status (P3.4, 2026-08-04):** flow B is built — approval
> creates the intent (when keys are present) and the `/hooks/onvo` webhook
> (constant-time secret comparison, idempotent via the `onvo_event` table, ids
> persisted in `onvo_payment`) is the single source of truth for payment.
> Covered by integration tests (invalid signature 401, succeeded→PAID,
> duplicate no-op, failed recoverable). **Real intent creation is still
> unexercised against a live sandbox.** With no keys the adapter declares
> itself disabled and approval keeps working with manual payment coordination.
>
> Note that ONVO is **not yet registered as a Medusa payment provider** — see
> [ADR-0006](0006-onvo-as-medusa-payment-provider.md), accepted but not
> implemented.

# ADR 0003 — Pablo: ONVO Pay charge moment and state model

Status: **decision made** (P3.0, 2026-08-04). Sources: ONVO's official
documentation as consulted that day — [API](https://docs.onvopay.com/en/api) ·
[manual capture](https://docs.onvopay.com/en/payments/manual-capture) ·
[webhooks](https://docs.onvopay.com/en/webhooks) ·
[testing](https://docs.onvopay.com/en/payments/testing).

## Confirmed ONVO capabilities

- JSON REST API; `onvo_test_` / `onvo_live_` keys (Bearer). Sandbox available.
- **Payment Intents** with a lifecycle (`requires_capture`,
  `requires_payment_method`, `succeeded`, `canceled`), **Checkout Sessions**
  (hosted), refunds (full and partial), SINPE Móvil, card.
- **Separate authorization and capture**: `captureMethod: "manual"` when
  creating the intent; full or partial capture (`amountToCapture`); cancelling
  releases the funds. **Decisive restriction, quoted verbatim**: *"Manual
  capture is only available for card payments in 100% API integrations"* — NOT
  available for SINPE Móvil, SINPE PIN or Credix, nor through the embedded
  Checkout/SDK. Authorization expiry is NOT specified in the documentation.
- **Webhooks**: `payment-intent.succeeded` / `payment-intent.failed` /
  `payment-intent.deferred` (awaiting external confirmation — the SINPE case),
  `checkout-session.succeeded`, `mobile-transfer.received`. Payload is
  `{type, data}`; amounts in **minor units** (500000 = ₡5,000.00); dates
  ISO 8601 UTC. Verification via the **`X-Webhook-Secret`** header (a shared
  secret — NOT a cryptographic HMAC signature). The documentation requires
  idempotent processing and tolerance of out-of-order events; it does not
  document a retry policy.

## Decision: Option B — approve first, pay afterwards

```
Customer submits order → PENDING_REVIEW (no charge)
→ Pablo approves → APPROVED + payment is enabled
→ customer pays (ONVO: SINPE or card) → webhook confirms → PAID
→ PREPARING → OUT_FOR_DELIVERY → DELIVERED
```

Why B and not A (the brief's a priori preference):

1. **A excludes SINPE.** Manual capture is card-only; SINPE Móvil is the
   dominant method in Costa Rica (~76% of adults, per the playbook). A
   card-only flow, or one that branches by method, doubles the states and
   degrades the UX of the most-used method.
2. **Undocumented authorization expiry.** Pablo's business reviews orders at
   human pace; an authorization that expires within an unknown window is a
   failed capture waiting to happen.
3. **B mirrors the business**: nobody pays for an order Pablo has not yet
   confirmed — which eliminates the frequent refunds Pablo explicitly wants to
   avoid.

Accepted cost: a second step for the customer (paying after approval, at
`/pedido/:token/pagar` with an access token). Mitigation: the link appears on
the confirmation screen and Pablo can resend it over WhatsApp (manual in P3).

Option C (charge then refund) is rejected for the normal flow: the refunds API
exists and will be used only for the documented exceptional case.

## Resulting states

Three separate axes — never a single field:

- **Operational** (`order.metadata.operational_status` plus one row per
  transition in the `order_status_history` module): `PENDING_REVIEW → APPROVED
  → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, with `REJECTED` (reason
  mandatory) from review and an exceptional `CANCELLED` (reason).
  `OUT_FOR_DELIVERY`/`DELIVERED` are the provisional reading of the client's
  "when it arrived" — documented; no `ARRIVED` state was added.
- **Payment** (`order.metadata.payment_state` plus persisted ONVO ids):
  `NOT_STARTED → PAYMENT_PENDING → PAID | FAILED` (plus an exceptional
  `REFUND_PENDING → REFUNDED`). SINPE's `payment-intent.deferred` keeps the
  order at `PAYMENT_PENDING`. The browser callback never confirms payment —
  only the webhook does.
- **Fulfillment**: Medusa's native fulfillment, unmodified.

Valid transitions (guards are server-side; anything else → 400):

```
PENDING_REVIEW → APPROVED | REJECTED
APPROVED       → PREPARING | CANCELLED
PREPARING      → OUT_FOR_DELIVERY | CANCELLED
OUT_FOR_DELIVERY → DELIVERED
REJECTED / DELIVERED / CANCELLED → (terminal; reopening only by explicit admin action)
```

Every transition records: previous state, new state, timestamp, actor, source,
and reason (mandatory on REJECTED/CANCELLED) — the raw material for the
requested KPIs (time between states, rejection rate, failed-payment rate).

## Provisional assumptions on record

1. ~~**₡20,000 minimum on the pre-tax product subtotal** — pending confirmation
   of before/after IVA.~~ **RESOLVED**: confirmed pre-IVA by the client
   (2026-08). See [ADR-0013](0013-minimum-order-pre-tax.md).
2. **The IVA rate is a labelled development fixture**, not a fiscal rule. Still
   a **production blocker**, but for a sharper reason than the rate itself:
   per-product CABYS classification decides whether 1% (canasta básica) or 13%
   applies. See [ADR-0012](0012-iva-rate-is-a-development-fixture.md).
3. Webhook verification by shared secret (an ONVO limitation) is compensated
   with HTTPS, a strong secret, constant-time comparison and strict idempotency
   (a processed-events table).

## Reported blocker — SUPERSEDED

> Superseded by [ADR-0005](0005-payment-gateway-onvo.md): development proceeds
> on the **developer's** sandbox keys, and the flow is re-tested against the
> client's own keys before go-live. Work is no longer blocked on the client.

**Sandbox credentials for Pablo's ONVO account** (`onvo_test_...` plus webhook
secret). The account belongs to the client; developer accounts are not used.
Until they arrive, P3.4 is implemented as an explicitly incomplete adapter
behind configuration (`ONVO_SECRET_KEY` absent → payment flow disabled with a
clear message), and the brief's tests 22–29 and 32 remain pending a real
sandbox.
