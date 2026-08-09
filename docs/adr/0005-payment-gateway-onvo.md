---
status: accepted
date: 2026-08
---

# ADR 0005 — Payment gateway: ONVO Pay

## Context

Costa Rica needs a gateway that supports SINPE Móvil, the dominant consumer
payment method (~76% of adults). Stripe does not support merchants in Costa
Rica at all, so the accelerator's default provider is unavailable here.

## Decision

**ONVO Pay as the sole payment gateway** for this client.

## Alternatives considered

| Gateway | Why not |
|---|---|
| Tilopay | SINPE commission 2% vs ONVO's 1.5% |
| GreenPay | Higher cost, weaker API surface |
| BAC Credomatic | Better card rate, but requires bank affiliation and a setup fee not justified at this volume |
| PayPal | Not how Costa Ricans pay day to day |
| Stripe | **Does not support Costa Rican merchants** |

ONVO wins on: lowest SINPE commission on the market (1.5%), no monthly or
setup fee, modern REST API with sandbox, and both SINPE Móvil and card.

## Consequences

- **No official Medusa plugin exists.** The payment provider must be written by
  hand — see [ADR-0006](0006-onvo-as-medusa-payment-provider.md).
- Webhook verification is a shared secret in `X-Webhook-Secret`, **not an HMAC
  signature**. Compensating controls are recorded in
  [ADR-0003](0003-pablo-onvo-charge-moment.md).
- Manual capture is card-only, which is what forces the approve-then-pay flow
  in [ADR-0003](0003-pablo-onvo-charge-moment.md).
- Stripe remains registered in `medusa-config.ts` behind an env flag for the
  white-label base. It is unused by this client and is pruning debt.

## Credentials: two stages

Sandbox and production keys come from **different accounts**, deliberately:

| Stage | Account | Keys |
|---|---|---|
| Development / sandbox | **The developer's** ONVO account | `onvo_test_...` |
| Before production | **The client's** account (Notorious Fruits) | `onvo_test_...` then `onvo_live_...` |

Using developer sandbox keys unblocks integration work immediately instead of
waiting on the client. **The full flow must be re-tested against the client's
own sandbox keys before go-live** — account-level configuration (enabled
payment methods, SINPE registration, webhook endpoints) does not transfer
between accounts, so a green run on our account does not prove theirs works.

Production keys are never held by the developer and never enter the
repository. Account ownership and its tax consequences are in
`docs/business-decisions.md`.
