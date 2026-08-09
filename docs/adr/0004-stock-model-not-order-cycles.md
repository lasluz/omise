---
status: accepted
date: 2026-08
---

# ADR 0004 — Business model: stock with an availability toggle, not order cycles

## Context

The original reading of the business assumed **order cycles**: customers order
during a window, the client consolidates a shopping list, buys at CENADA, and
reconciles afterwards. That model implies selling before buying, which in turn
implies partial capture for short-fills, store credit, and market lists.

Discovery contradicted it. Pablo operates a warehouse at Mercado de Mayoreo,
**holds stock**, gets roughly a week of price stability from suppliers, and
updates prices once or twice a week.

## Decision

Standard e-commerce against held stock. No order cycles, no purchase window,
no consolidated market list, no post-purchase reconciliation.

**Availability is a per-product on/off switch, not a unit count.** Medusa's
inventory module stays off (`manage_inventory: false` on every produce
variant); the client marks a product available or sold out.

## Alternatives considered

- **Order cycles with post-purchase reconciliation** — rejected: the premise
  (sell first, buy after) is not how the business works.
- **Full inventory tracking with unit counts** — rejected: nobody is going to
  keep a live kilo count of tomatoes accurate, and a wrong count blocks real
  sales. With tracking on and no stock levels configured, Medusa hard-fails
  cart creation ("not associated with any stock location"), so off is both the
  honest model and the safe default.

## Consequences

- Substantially smaller scope: no partial capture for short-fills, no store
  credit, no packing/shopping lists.
- A standard commerce framework becomes a good fit — this is what makes
  [ADR-0001](0001-medusa-decision.md) hold.
- Overselling is possible in principle. ~~Accepted: Pablo reviews every order
  before approving it ([ADR-0003](0003-pablo-onvo-charge-moment.md)), so the
  review step is the backstop that inventory counts would otherwise provide.~~
  **Backstop replaced by [ADR-0015](0015-pay-at-checkout-two-state-orders.md):**
  there is no review step any more, and none is needed. Pablo's warehouse is in
  Mercado de Mayoreo — if he is short, he buys there, so there is essentially
  always product. "Sold out" is reserved for genuine seasonal unavailability,
  and an order that truly cannot be filled is refunded.
- The availability toggle still needs a surface in the Admin. Not built yet.

## Correction

`docs/decisions.md` previously recorded this as *"standard e-commerce with
inventory tracking"*. That was wrong and contradicted the implementation. The
decision is stock-based selling **without** unit tracking.
