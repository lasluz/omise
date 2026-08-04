---
status: in-progress
---

# Pablo — produce vertical slice (Costa Rica)

Status: **P1 + P2A + P2B shipped** (CR groundwork + tier pricing proven live;
price integrity/audit per `docs/adr/0002-pablo-price-integrity.md`; dedicated
"Precios" admin screen) · P3 storefront es/checkout-1-pantalla [todo] ·
P4 ADR gate final de produce [todo].
Brief: `pablo-costa-rica-produce-dev-agent-prompt.md` (Downloads); questions
for the client: `sales/clients/pablo/discovery.md`.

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

## P2A (shipped 2026-08-04) — price integrity, applied tier, audit

Full detail + evidence in `docs/adr/0002-pablo-price-integrity.md`. Summary:

- **Native snapshot verified at the DB level**: `order_line_item.unit_price`
  (+ `raw_unit_price` BigNumber) with denormalized product/variant identity;
  price A → order → price B flow proven live and in tests.
- **Applied tier** frozen into `order.metadata` (applied_tier, group id,
  price list id, is_guest_order) by the unified `order-placed` subscriber
  (one subscriber for tier + review flag — separate ones raced on metadata).
- **`price_history` module** + admin-boundary capture middleware — audits
  native-Admin edits too (the P1 gap is CLOSED); captures serialized +
  transient-retry so back-to-back edits don't drop rows.
- **Single-tier guard** at both admin group-assignment routes (400 + Spanish
  message). 2.18 repro: multi-group no longer kills price lists (old
  medusa#11875) — cheapest wins instead; rule kept for determinism.
- **Currency-aware review thresholds** (was flat 1000 across currencies —
  flagged ₡2,600 ≈ $5 orders as high-value; now per-currency map).
- Tests: `integration-tests/http/pablo-price-integrity.spec.ts` — 9 blocks
  covering the brief's 10 mandatory cases, 9/9 green.
- **Admin-native evaluation: insufficient for the weekly flow** (~16 steps /
  3 surfaces per product, EUR/USD/CRC column risk, no 3-tier view, no
  history UI) → recommendation is a dedicated Admin UI Route (product × tier
  grid, CRC-only), deferred to P2B by the brief's own rule.

## P2B (shipped 2026-08-04) — pantalla "Precios"

One Admin surface for Pablo's weekly flow. Architecture:

- **UI Route** `src/admin/routes/precios/page.tsx` → sidebar "Precios":
  CRC-only grid (producto / presentación / SKU / three tier prices / última
  actualización), accent-insensitive search, edit Drawer (3 inputs), history
  Drawer per variant. Provisional tier labels (Precio hogar/cliente/especial).
- **Routes** (admin-authenticated): `GET /admin/produce-prices` (rows — only
  variants with a CRC price; demo/foreign rows filtered),
  `POST /admin/produce-prices/:variant_id` (body = exactly `{household,
  regular, special}`, zod strict; price/list/set ids and currency resolved
  SERVER-side, so manipulated ids are impossible by construction),
  `GET .../history`.
- **Atomicity**: `updateProducePricesWorkflow` composes core workflows via
  `runAsStep` (variant update + price-list update + price-list create) — on
  any failure, executed steps roll back via their native compensation; the
  route reports full failure, never partial success.
- **Audit**: the route writes `price_change` rows itself (exact diffs, actor,
  `source: admin-api`); identical values are skipped (`changed: 0`). The P2A
  middleware still covers native-Admin edits — two capture paths, no overlap.
- **Medición** (objetivo del brief):

  | | Admin nativo | Pantalla P2B |
  |---|---|---|
  | Superficies | 3 (Products + 2 Price Lists) | **1** |
  | Pasos por producto (3 precios) | ~16 | **~4** (buscar → Editar → 3 montos → Guardar) |
  | Riesgo moneda equivocada | alto (grilla EUR/USD/CRC) | **cero** (solo CRC existe) |
  | Vista conjunta de tiers / historial | no / no | **sí / sí** |

- **Instrucciones para Pablo**: Admin → "Precios" → buscar el producto →
  Editar → escribir los tres montos en colones → Guardar. "Historial" muestra
  quién cambió qué y cuándo. Los pedidos ya hechos nunca cambian de precio.
- Tests: `pablo-produce-prices.spec.ts` (8 blocks / 15 required checks,
  self-contained per test — **the integration runner restores the DB snapshot
  before every `it`**, mutations don't survive between tests; gotcha worth
  remembering). Suite total: 20/20.

## Next phases

- **P3**: storefront Pablo mode — `verde` brand pinned to the CR region,
  Spanish copy, single-screen guest checkout (nombre/teléfono/dirección/
  notas), native `q=` search. **Blocked on Pablo's answers** (tier names, IVA,
  payment method, minimum order, order approval) per the P2B brief.
- **P4**: produce gate ADR (the brief's 12 questions), discovery doc handed
  to Pablo.
