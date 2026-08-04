---
status: in-progress
---

# Pablo — produce vertical slice (Costa Rica)

Status: **P1 shipped** (CR groundwork + tier pricing proven live) ·
P2 price-history [todo] · P3 storefront es/checkout-1-pantalla [todo] ·
P4 tests+ADR-0002 [todo]. Brief: `pablo-costa-rica-produce-dev-agent-prompt.md`
(Downloads); questions for the client: `sales/clients/pablo/discovery.md`.

## Decision log

### Tier pricing = native customer groups + override price lists [shipped]

`HOUSEHOLD` is the variant's base CRC price — guests and group-less customers
get it with zero configuration. `REGULAR` / `SPECIAL` are native customer
groups, each targeted by ONE price list (`type: override`, rule
`customer.groups.id`). Pablo edits both through Medusa Admin without code.
Verified through the real store API (2026-08-04, Medusa 2.18, seed data):

| Caller                "Tomate 1 kg" | price | cart total ×3 |
|---|---|---|
| Guest                 | ₡1,500 | ₡4,500 |
| Customer, no group    | ₡1,500 | — |
| Customer in REGULAR   | ₡1,300 | ₡3,900 |
| Customer in SPECIAL   | ₡1,150 | — |

Self-assignment is structurally impossible: the store API has no
customer-group mutation surface (`POST /store/customers/me` with `groups`
→ 400); assignment is admin-only.

**Constraint — one group per customer.** Medusa ignores group price lists
when a customer belongs to several groups (medusajs/medusa#11875, #13034).
One tier ≡ one group membership; P4 adds a test asserting we never
double-assign.

**Limitation accepted for now:** all SPECIAL customers share one price.
Per-customer negotiated prices (discovery Q4) would need per-customer price
lists or a custom module — deferred until Pablo answers.

### Units of sale = variants with a "Presentación" option [shipped]

Kg / unidad / caja / bandeja / saco / rollo are product variants (option
"Presentación"), each with its own three tier prices — exactly the shape the
per-tier price lists need. Variable FINAL weight (settle-after-weighing) is
NOT modeled; if discovery Q10/Q11 answer yes, that becomes an
authorize-then-capture + order-edit workstream (the weakest Medusa fit per
ADR-0001 Q7).

### No inventory management on produce [shipped]

`manage_inventory: false` on all produce variants. Whether Pablo tracks stock
is discovery Q18; with tracking on and no stock levels, carts hard-fail
("not associated with any stock location"), so off is both the safe default
and the honest model. Revisit when Q18 is answered.

### Payments deferred [decided]

First slice ends at order submission via `pp_system_default` (order visible
to Pablo, payment settled outside the system — cash/SINPE/transfer, discovery
Q12–13). No Stripe for this client; ONVO/Tilopay/SINPE evaluation is a later
decision note per the playbook's CR research.

## Seed / operational notes

- `apps/commerce/src/scripts/seed-pablo-produce.ts` — idempotent-ish (aborts
  if the Costa Rica region exists): CRC store currency, CR region + tax
  region, CR service zone + ₡0 provisional shipping option, REGULAR/SPECIAL
  groups, 5-product catalog (7 variants), two override price lists. Run:
  `npx medusa exec ./src/scripts/seed-pablo-produce.ts`.
- `backfill-produce-no-inventory.ts` — one-off for databases seeded before
  the manage_inventory fix.
- Test customers (password `pablo-test-2026`): `cliente-sin-grupo@test.cr`,
  `cliente-regular@test.cr` (REGULAR), `cliente-especial@test.cr` (SPECIAL).

## Next phases

- **P2**: applied-tier snapshot on order (subscriber, server-side only) +
  `price-history` module (who/when/old/new/tier/variant) + a Pablo admin
  page editing the three prices per product in one screen (writes history;
  known gap: edits through the native Admin bypass history — documented).
- **P3**: storefront Pablo mode — `verde` brand pinned to the CR region,
  Spanish copy, single-screen guest checkout (nombre/teléfono/dirección/
  notas), native `q=` search.
- **P4**: the brief's 10 tests, ADR-0002 (12 gate questions), discovery doc
  handed to Pablo.
