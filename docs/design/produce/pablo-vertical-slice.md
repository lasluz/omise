---
status: in-progress
---

# Pablo — produce vertical slice (Costa Rica)

Status: **P1 + P2A + P2B shipped** (CR groundwork + tier pricing proven live;
price integrity/audit per `docs/adr/0002-pablo-price-integrity.md`; dedicated
"Precios" admin screen) · P3 storefront es/checkout-1-pantalla [todo] ·
P4 ADR gate final de produce [todo].
Decisions: [`docs/decisions.md`](../../decisions.md) (index) — this file is a
build log, the ADRs are authoritative. Questions for the client:
`sales/clients/pablo/discovery.md`. (The original brief lived at
`pablo-costa-rica-produce-dev-agent-prompt.md` in someone's Downloads folder
and is not available in the repo.)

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

Kg / unidad / caja / bandeja / saco / rollo **/ malla** are product variants
(option "Presentación"), each with its own three tier prices — exactly the
shape the per-tier price lists need. Canonical list and its open questions:
[ADR-0009](../../adr/0009-units-of-sale-as-variants.md) (`malla` is supported
but not yet in the seed; the definitive list is pending the client). Variable FINAL weight (settle-after-weighing) is
NOT modeled; if discovery Q10/Q11 answer yes, that becomes an
authorize-then-capture + order-edit workstream (the weakest Medusa fit per
ADR-0001 Q7).

### No inventory management on produce [shipped]

`manage_inventory: false` on all produce variants. Whether Pablo tracks stock
is discovery Q18; with tracking on and no stock levels, carts hard-fail
("not associated with any stock location"), so off is both the safe default
and the honest model. Revisit when Q18 is answered.

### ~~Payments deferred~~ [SUPERSEDED]

> **Superseded by [ADR-0003](../../adr/0003-pablo-onvo-charge-moment.md) and
> [ADR-0005](../../adr/0005-payment-gateway-onvo.md).** The evaluation this
> section deferred has happened: the gateway is **ONVO Pay**, and payment is
> taken **inside** the system after Pablo approves the order — not settled
> outside it.
>
> Still true: no Stripe for this client (it does not serve Costa Rican
> merchants), and the first slice did end at order submission via
> `pp_system_default`.

Original text: first slice ends at order submission via `pp_system_default`
(order visible to Pablo, payment settled outside the system — cash/SINPE/
transfer, discovery Q12–13). No Stripe for this client; ONVO/Tilopay/SINPE
evaluation is a later decision note per the playbook's CR research.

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
  > Estas credenciales (y el usuario admin local que crees con
  > `npx medusa user -e ... -p ...`) son **exclusivamente locales** y no
  > deben reutilizarse fuera del entorno de desarrollo. Los entornos
  > compartidos inyectan sus propios secretos; nada de esto existe en
  > staging/producción.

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
- **All-or-nothing OBSERVABLE result via compensation — not strict DB
  atomicity**: `updateProducePricesWorkflow` composes core workflows via
  `runAsStep` (variant update → price-list update → price-list create); on
  failure, executed steps roll back through each core workflow's own
  compensation and the route reports full failure. Failure-mode analysis
  (incl. audit-write failure and compensation failure) lives in ADR-0002's
  P2B appendix; rollback proven by test.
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

## P2C (shipped 2026-08-04) — cierre técnico y gate de descubrimiento

- **Terminología corregida** en ADR-0002: "workflow compuesto con
  compensación / resultado observable todo-o-nada", nunca "atomicidad
  estricta"; análisis completo de fallos (incl. fallo del historial → éxito
  con `audit_warning`, y fallo de compensación → detección por grilla +
  ausencia de fila auditada).
- **Test de rollback**: fallo inyectado en el último paso del workflow (price
  list inexistente) tras ejecutar los pasos previos → error reportado, precio
  base restaurado por compensación (el 4444 nunca sobrevive), CERO filas de
  historial. Suite: 21/21.
- **Smoke visual real** (Playwright headless, `scripts/e2e-precios-smoke.mjs`):
  **11/11 checks** — navegación, grilla ₡ es-CR sin USD/EUR, búsqueda
  (exacta/fragmento/mayúsculas/SKU/acentos/sin resultados), drawer de edición
  (prefill, negativo rechazado, guardado refresca fila + toast), historial
  (tier/antes→después/actor), vuelta a otras rutas, y anónimo redirigido a
  login sin ver datos. Evidencia: 8 capturas (guardadas fuera del repo).
  Hallazgo menor aceptado: los toasts se apilan unos segundos (sonner).
- **Credenciales locales confinadas**: la contraseña del admin local no está
  en ningún archivo versionado; el smoke script exige `ADMIN_EMAIL`/
  `ADMIN_PASSWORD` por entorno (sin defaults); clientes de prueba documentados
  con nota explícita de solo-local; `.env.example` sin contraseñas reales.
- **Gate de descubrimiento listo**: guion de sesión
  (`sales/clients/pablo/p3-discovery-session.md`, 6 bloques, apto WhatsApp) y
  matriz de decisión con variantes P3-A/B/C
  (`docs/design/produce/pablo-p3-decision-matrix.md`).

## P3 (shipped 2026-08-04) — storefront es + aprobación + ONVO (parcial)

Respuestas reales de Pablo incorporadas (matriz llenada): tiers
Hogar/Regular/Especial, peso FIJO, Pablo aprueba, 4 provincias, mínimo
₡20.000 (supuesto pre-IVA), envío gratis, ONVO. ADR-0003 = opción B
(aprobar→pagar; la captura manual de ONVO es solo-tarjeta y SINPE domina).

- **Backend**: config central `pablo-config.ts`; guard de completación
  (mínimo + provincia, solo carritos CRC, mensajes es-CR); módulo
  `order_status_history` (KPIs); máquina de estados con guardas
  (`pablo-order-flow.ts`); cola `/admin/pablo-orders` + transiciones;
  `/store/pablo-config`; IVA fixture 13% etiquetado; módulo `onvo`
  (intents + ledger de eventos) y webhook `/hooks/onvo`.
- **Storefront**: copy es/en (`getCopy`), verde→CRC (bug del spike
  corregido), búsqueda, carrito con desglose + aviso de mínimo, checkout
  review-first de una pantalla, confirmación "recibido" (nunca "confirmado").
- **Verificación**: 27/27 integración (los specs previos actualizados —
  ahora deben cumplir mínimo+provincia, señal de que las reglas muerden);
  **9/9 E2E con navegador real** (`scripts/e2e-pablo-smoke.mjs`, capturas):
  catálogo→mínimo bloquea→desbloqueo→checkout→#pedido recibido→cola de
  Pablo→ciclo hasta DELIVERED. Builds de producción de ambas apps verdes.
- **Gotchas**: `/store/*` exige publishable key hasta para config pública
  (el fetch del storefront la olvidaba → select de provincias vacío);
  `query.graph` hidrata con `items.*` (no `*items`) y campos parciales de
  items rompen totales computados.
- **Bloqueado**: creación real de intents ONVO + pruebas sandbox (llaves de
  la cuenta de Pablo); página de pago del cliente post-aprobación (P3.6,
  diseñar con las llaves en mano).

## Next phases

- **P3.6**: sandbox ONVO real (llaves del **desarrollador** primero — ver
  [ADR-0005](../../adr/0005-payment-gateway-onvo.md); las de Pablo antes de
  producción) + página de pago `/pedido/:token/pagar` con token opaco de 256
  bits ([ADR-0008](../../adr/0008-payment-page-route-and-token.md)) + eventos
  `checkout-session.succeeded` y `mobile-transfer.received`. Registrar ONVO
  como `AbstractPaymentProvider`
  ([ADR-0006](../../adr/0006-onvo-as-medusa-payment-provider.md)) es
  prerrequisito.
- **P4**: gate final del vertical produce (12 preguntas del brief P3),
  notificaciones al cliente (WhatsApp manual hoy), UI de cola para Pablo
  dentro del Admin (hoy vía API/Admin nativo).
