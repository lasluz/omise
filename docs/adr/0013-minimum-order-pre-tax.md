---
status: accepted
date: 2026-08
---

# ADR 0013 — Minimum order is ₡20,000 on the pre-tax subtotal

## Context

The ₡20,000 minimum was confirmed with the client on 2026-08-04, but *what the
₡20,000 is measured against* was left open. The implementation picked the
**pre-tax product subtotal** and marked it provisional:

```ts
MINIMUM_RULE: "PRE_TAX_SUBTOTAL" as const
```

The open question mattered: with 13% VAT, a ₡19,000 cart clears a post-tax
threshold but fails a pre-tax one. Different rule, different customers turned
away.

## Decision

**₡20,000 measured on the product subtotal, before IVA.** Confirmed with the
client 2026-08.

This matches the existing implementation — no code change is required, only the
removal of the provisional marker.

## Where it is enforced

- **Backend, authoritatively**: a middleware on `POST /store/carts/:id/complete`
  rejects below-minimum CRC carts with a Spanish message naming the shortfall.
  The browser is never the enforcement point.
- **Storefront, as a hint**: cart and checkout show how much is missing and
  disable the continue action.

Shipping is free and therefore never counts toward the minimum. The rule
applies only to CRC carts, so the white-label base is unaffected.

## Consequences

- Unaffected by [ADR-0012](0012-iva-rate-is-a-development-fixture.md): because
  the threshold is pre-tax, resolving the CABYS/VAT question cannot move the
  minimum.
- Existing integration tests assert the exact boundary (a ₡20,000 subtotal is
  accepted) and the below-minimum rejection. They already encode this rule.
- Changing it later means editing one constant and its single usage in
  `apps/commerce/src/utils/pablo-config.ts`.
