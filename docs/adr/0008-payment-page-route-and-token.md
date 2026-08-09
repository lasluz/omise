---
status: accepted
date: 2026-08
---

# ADR 0008 — Payment page: route and access token

## Context

[ADR-0003](0003-pablo-onvo-charge-moment.md) puts payment after approval, on a
page the customer reaches from a link. In phase one Pablo **resends that link
by WhatsApp** by hand.

The link is therefore a **bearer credential**: whoever holds it can see the
order and pay it. There is no login — guest checkout is the whole point.

Prior documents disagreed on the shape: ADR-0003 said `/pedido/:id/pagar`,
`pablo-vertical-slice.md` said `/pedido/:token/pagar`.

## Decision

**`/pedido/:token/pagar`**, where the token is an opaque random secret — never
the order id.

- **256 bits** of randomness, base64url-encoded.
- Generated when the order is approved and the ONVO intent is created.
- Stored **hashed**; the plaintext exists only inside the link. A leaked
  database backup does not yield working payment links.
- **Expires**, and is single-purpose: invalidated once payment is confirmed.
- **Regenerable** by Pablo, which invalidates the previous link.

## Why not the order id

Medusa order ids are ULIDs (`order_01KZD3W...`): they embed a timestamp and are
lexicographically monotonic, so one known id narrows the search for its
neighbours. `display_id` is worse — a sequential integer. Either makes
enumerating other customers' orders trivial, and each enumerated order is a
payable link.

## Consequences

- The order needs a place to hold the token hash and its expiry — the
  `onvo_payment` model is the natural home.
- A store-facing route is needed to resolve a token to its order. Today the
  only custom store route is `/store/pablo-config`.
- **WhatsApp fetches URLs to build link previews.** The page must therefore
  have **no side effects on `GET`** — no "mark as seen", no intent creation on
  load — and should be `noindex`.
- Token expiry needs a defined window and a clear expired-link message in
  Spanish. Not yet specified; Pablo can always regenerate.

## Not built

None of this exists yet. It is the critical path for the MVP alongside
[ADR-0006](0006-onvo-as-medusa-payment-provider.md).
