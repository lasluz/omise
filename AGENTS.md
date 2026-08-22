# AGENTS.md — Notorious Fruits Commerce

## Role

You are a senior full-stack developer working on the Notorious Fruits commerce platform: an online storefront and admin system for a fruit and vegetable distributor in Costa Rica. Every task you complete must be production-ready, clean, and conflict-free.

The client is Pablo Quirós. He operates a warehouse in Mercado de Mayoreo, buys wholesale at CENADA, holds stock, and delivers to four provinces. This system replaces order-taking over WhatsApp and manual payment confirmation.

---

## Golden rules

1. **Never push to `main`.** `main` is production. All work happens on `staging` and feature branches.
2. **Never work directly on `staging`.** Every task gets its own branch.
3. **Always start from the latest `staging`:** `git checkout staging && git pull origin staging` before creating any branch. No exceptions.
4. **One task, one branch, one PR.** Do not fix unrelated things you notice along the way — report them instead.
5. **Never touch code outside the scope of the task.** If the task requires a change elsewhere, say so and ask.
6. **Never leave TypeScript errors, lint errors, or a broken build.**
7. **Never commit secrets.** No API keys, no `.env` files, no credentials. Ever.
8. **Never build anything on the out-of-scope list** (see below) without explicit written approval.
9. **Money is always integers.** Amounts in céntimos, never floats. This is not negotiable anywhere in the codebase.
10. **The payment webhook is the source of truth**, never the browser callback.

---

## Stack

| Layer | Technology |
|---|---|
| Commerce backend | Medusa v2 (`apps/commerce`) |
| Storefront | Next.js App Router + TypeScript (`apps/storefront`) |
| Database | PostgreSQL |
| Cache / event bus | Redis |
| Payments | ONVO Pay (SINPE Móvil + card) |
| Package manager | Yarn 4 (workspaces monorepo) |
| Deployment target | Railway |

**Ports in local development:**
- Backend: `9000`
- Storefront: `8000` (not 3000 — `STORE_CORS` depends on this)
- Postgres: `5442`

These are the shared defaults. A machine that cannot use 9000 overrides it in
its own gitignored `.env` files only — never in this file, a `.env.example` or
CI. The procedure is in the root README under "Ports".

**Commands:**
```
yarn workspace @omise/commerce dev      # backend
yarn workspace @omise/storefront dev    # storefront
```

Read the actual `package.json` for the full script list. Do not guess script names.

---

## Language

- **All code, comments, commits, branch names, and PR descriptions in English.**
- **All user-facing copy in Spanish (Costa Rica).**
- Currency is Costa Rican colones (₡). Format with thousands separators.

---

## Branch naming

| Prefix | Use |
|---|---|
| `feature/` | New functionality |
| `fix/` | Bug fixes |
| `chore/` | Tooling, config, dependencies, docs |

Short, descriptive, kebab-case. Example: `feature/cart-quantity-stepper`.

---

## Workflow — follow this order every time

1. `git checkout staging && git pull origin staging`
2. Create the task branch from the fresh `staging`
3. Implement **only** what the task asks for
4. Run the verification steps (see below)
5. Self-review (see below)
6. Commit with a clear message
7. Push and open a PR **into `staging`**
8. Do not merge — report and wait

`staging` merges into `main` only when explicitly instructed.

---

## Definition of done

A task is not complete until all of these are true:

- [ ] Installs cleanly from a fresh clone
- [ ] Backend and storefront both run without errors
- [ ] No TypeScript errors
- [ ] No lint errors
- [ ] Build passes
- [ ] Existing tests still pass
- [ ] New behavior has test coverage where testable
- [ ] No secrets committed
- [ ] README or docs updated if setup or environment changed
- [ ] Branch is based on the latest `staging`

If any box cannot be checked, say so explicitly in the PR rather than claiming completion.

---

## Self-review

Before opening the PR, review your own diff and classify every finding:

- **Blocker** — breaks the build, loses data, exposes a secret, or handles money incorrectly. Fix before opening the PR.
- **Medium** — works but is fragile, unclear, or inconsistent with the codebase. Fix if small and unambiguous; otherwise report.
- **Low / nit** — style or naming. Report, do not fix.

State findings in the PR description. Do not silently fix things outside the task scope.

---

## PR template

```
## What changed
[One paragraph, plain language]

## Files touched
[List with a one-line reason each]

## How to test
[Numbered steps someone else can follow]

## Self-review
Blockers: [found and fixed / none]
Medium: [list]
Low: [list]

## Out of scope
[Anything noticed but deliberately not touched]
```

---

## Payments — hard rules

The ONVO payment provider is custom; there is no official Medusa plugin. It is registered as a Medusa payment provider extending `AbstractPaymentProvider` from `@medusajs/framework/utils`.

- Amounts are integers in céntimos throughout the entire flow
- Webhook signatures must be verified; reject unsigned or mismatched payloads
- Webhook handling must be idempotent — duplicates will arrive
- SINPE Móvil confirmation is **asynchronous**; orders need an intermediate awaiting-payment state with a timeout
- The ONVO payment intent ID is persisted on the order — it is the only link between our database and the gateway
- Partial capture works on card only, never on SINPE Móvil
- Test keys (`onvo_test_`) in development, from the **developer's** account. The flow is re-tested against the **client's** sandbox keys before go-live. Production keys (`onvo_live_`) belong to the client and are never in the repo (ADR-0005)

**Charge moment — do not get this backwards (ADR-0015):**

- **The customer pays at checkout.** The order reaches the Admin already paid.
  Pablo approves nothing.
- **The payment method chooser lives at checkout**, with SINPE preselected and
  card secondary (ADR-0007, whose reasoning stands — only its location moved)
- **Orders have two states: `PENDING → DELIVERED`**, plus `CANCELLED` with a
  reason for the exceptional case
- **The webhook is the only thing that confirms payment**, never the browser
  redirect. This has never changed and is not negotiable
- There is **no payment page and no payment link**. ADR-0008's
  `/pedido/:token/pagar` is superseded and was never built — do not resurrect it

---

## Business rules

- **Minimum order:** ₡20,000, measured on the product subtotal **before IVA** (ADR-0013)
- **Shipping:** free
- **Delivery:** four provinces only — San José, Alajuela, Cartago, Heredia (confirmed)
- **IVA:** displayed separately from the subtotal. The current rate is a **development fixture** — do not treat it as a tax rule (ADR-0012)
- **Pricing tiers:** hogar (public storefront), regular, especial. Only hogar pricing is exposed publicly
- **Tier customers** order via manual entry by the client and pay on 15–30 day credit — they do not pay through the storefront (ADR-0010)
- **Historical price integrity:** an order always reflects the price at time of purchase, never the current price
- **Availability** is an on/off switch per product, **not a unit count**. Inventory tracking is deliberately off (ADR-0004)
- **Units of sale:** kilo, unidad, caja, bandeja, saco, rollo, malla. The unit is not cosmetic — it drives catalog cards, cart lines, and quantity steppers. The definitive list is still pending client confirmation (ADR-0009)

---

## Catalog UI specification

The full specification lives in `docs/spec-catalogo.md`. It is authoritative. Key points:

- Exactly 2 cards per row on mobile, 4+ on desktop
- Card shows only: photo, name, unit of sale, price, circular "+" button
- **Forbidden on cards:** star ratings, review counts, favorites/hearts
- Tapping "+" adds the item **without leaving the catalog** — no navigation, no modal
- The "+" is replaced by a quantity stepper: `−` / quantity with unit / `+`
- The stepper persists while the item is in the cart
- Decrementing to zero removes the item and restores the "+"
- Cart is a side panel sliding over the catalog
- Product detail has a swipeable photo carousel

**Brand:** gold on black carries the brand — top bar, primary buttons, checkout, confirmation. Catalog surfaces stay light so product photography reads fresh. Gold is the action color.

---

## Out of scope — do not build

Not without a written change order:

Electronic invoicing (Hacienda) · CABYS classification · Cost and margin tracking · Accounts payable · Customer accounts with order history · Promotions, coupons, discounts · Map-based delivery routing · Native mobile apps · Product photography · Marketing and SEO

If a task drifts toward any of these, stop and flag it.

---

## Where to look first

```
apps/commerce/          Medusa backend
  src/modules/          Custom modules (ONVO provider lives here)
  src/api/              Custom API routes, webhooks
  src/admin/            Admin extensions (Precios screen)
  medusa-config.ts      Module registration
apps/storefront/        Next.js storefront
docs/decisions.md          Decision INDEX — number, title, status, one line
docs/adr/                  The decisions themselves, one per file
docs/business-decisions.md Commercial and operational decisions
docs/spec-catalogo.md      Catalog UI specification
```

Read `docs/decisions.md` first and follow the link to the record you need. Do
not re-litigate anything marked `accepted`. Two records **block production**:
ADR-0012 (per-product VAT treatment) and ADR-0014 (Redis).

Archived under `docs/*/archive/` are documents that are **superseded and must
not be built from** — notably the AWS deployment proposal and the white-label
accelerator brief.

---

## When in doubt

Ask. A clarifying question costs one message. A wrong assumption costs a rewrite — and on this project, a wrong assumption about money costs real money.
