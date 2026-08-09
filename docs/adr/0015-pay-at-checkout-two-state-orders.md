---
status: accepted
date: 2026-08
supersedes: 0003, 0007, 0008
---

# ADR 0015 — Payment happens at checkout; orders have two states

> **Supersedes [ADR-0003](0003-pablo-onvo-charge-moment.md)** (charge moment and
> state model), **[ADR-0008](0008-payment-page-route-and-token.md)** (the payment
> page and its access token, which was never built), and the *location* half of
> **[ADR-0007](0007-sinpe-primary-method-on-payment-page.md)**. It also replaces
> the overselling backstop recorded in
> [ADR-0004](0004-stock-model-not-order-cycles.md).

## Context

ADR-0003 built the order flow around Pablo approving each order before the
customer could pay: `PENDING_REVIEW → APPROVED → PREPARING → OUT_FOR_DELIVERY
→ DELIVERED`, with the ONVO payment intent created at the moment of approval
and the customer paying afterwards on a separate tokenised page.

The client rejected that outright on review (2026-08): an online store whose
owner has to manually approve every order defeats the point of having one. The
goal is to automate and speed up order-taking, not to relocate a manual step
from WhatsApp into an admin dashboard.

ADR-0003's own rationale for approve-then-pay rested on two things. Neither
survives contact with the corrected requirement:

1. **The manual-capture constraint.** ONVO's manual capture is card-only and
   unavailable for SINPE Móvil, so a flow that authorises now and captures
   after approval could not serve the dominant payment method. This only
   mattered because approval sat *between* authorisation and capture. Charging
   once, at checkout, needs no manual capture at all — the constraint
   disappears rather than being worked around.
2. **Avoiding refunds.** Pablo did not want frequent refunds, and review was
   the mechanism. See "Overselling" below: the premise was wrong about how the
   business actually restocks.

## Decision

**The customer pays at checkout. ONVO handles the money. The order arrives in
the Admin already paid.**

Order state collapses to two values:

```
PENDING → DELIVERED
```

- `PENDING` — the order was placed and paid for. It needs nothing from Pablo
  except fulfilment.
- `DELIVERED` — Pablo handed it to the customer and marked it so.

`PENDING_REVIEW`, `APPROVED`, `PREPARING` and `OUT_FOR_DELIVERY` are removed,
along with the approval action that created the payment intent. `CANCELLED`
survives as the exceptional path, with a reason, since a paid order that
cannot be delivered still has to be resolvable and refunded.

The payment state axis from ADR-0003 is unchanged and still separate:
`NOT_STARTED → PAYMENT_PENDING → PAID | FAILED`, plus the refund states.
**The webhook remains the only thing that confirms payment** — never the
browser redirect. That was the most important part of ADR-0003 and it is not
being revisited.

### Method selection moves to checkout

SINPE Móvil stays visually dominant and preselected, with card secondary — the
substance of ADR-0007 is untouched, because the reasoning was about cost and
visual hierarchy, not location. Only the surface changes: the chooser is at
checkout, because that is now where money is taken.

Note that ADR-0007 exists partly to *correct* earlier documents that placed the
chooser at checkout. Their instinct was right for this flow; they were wrong
only against the approve-first design that no longer applies.

### The payment page is deleted from the plan

ADR-0008 specified `/pedido/:token/pagar` with a 256-bit opaque token, hashed
at rest, 72-hour expiry, and Pablo resending the link over WhatsApp. That page
existed **only** because payment happened after approval, on a link the
customer had to come back to.

Paying at checkout removes the entire mechanism: no bearer link, no token
lifecycle, no expiry, no regeneration from the Admin, no leaked-link exposure.
**None of it was implemented**, so this costs no code — only the design.

## Overselling

ADR-0004 turned Medusa's inventory tracking off deliberately: availability is a
per-product on/off toggle, not a live kilo count, because nobody will keep such
a count accurate and a wrong one blocks real sales. **That decision stands.**

What changes is the backstop. ADR-0004 recorded the approval step as the thing
that catches overselling. With approval gone, there is no gate — and per the
client, none is needed:

> Pablo's warehouse is *in* Mercado de Mayoreo. If he is short on something, he
> buys it there. There is essentially always product.

So "sold out" is reserved for genuine seasonal unavailability — when nobody in
the market has the item — and is set by Pablo on the availability toggle. In
the rare case an order still cannot be filled, it is **refunded**. Refunds are
implemented ([ADR-0006](0006-onvo-as-medusa-payment-provider.md)).

This is ordinary e-commerce behaviour, and it is a smaller risk here than in
most stores precisely because restocking is a walk across the market rather
than a purchase order with lead time.

## Consequences

- **The admin transition route and the operational state machine shrink** to
  one meaningful transition (`PENDING → DELIVERED`) plus `CANCELLED`. The
  transition guards, the history table and the KPI raw material all stay —
  there is simply less to traverse.
- **Payment intent creation moves** from the approval action to checkout. The
  ONVO provider itself ([ADR-0006](0006-onvo-as-medusa-payment-provider.md)) is
  unaffected: it never knew or cared when the intent was created.
- **`createOnvoPaymentForOrder` in `src/utils/onvo-client.ts` becomes dead
  code** once checkout creates the intent through the provider. Removing it
  also resolves the duplicate ONVO client noted in ADR-0006.
- **SINPE's asynchrony now lands at checkout.** A SINPE transfer confirms out
  of band, so an order can be placed and sit at `PAYMENT_PENDING` before the
  webhook moves it to `PAID`. The Admin must show that difference, or Pablo
  will hand over produce that has not been paid for. This is the sharpest new
  risk this ADR introduces and it did not exist when payment happened on a
  dedicated page the customer could not leave.
- **Pablo never touches money or WhatsApp.** Name, address and contact details
  arrive on the order itself.
- The existing P3 integration tests encode the approval flow and will need
  rewriting alongside the state machine.

## Still open

- Customer accounts (email/password and Google), order history, and prefilling
  checkout from the account are **new scope** introduced in the same review.
  They are not specified here and need their own decision record.
- The availability toggle still has no Admin surface (carried over unchanged
  from ADR-0004).
