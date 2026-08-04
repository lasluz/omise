---
status: in-progress
---

# ADR 0001 — Is Medusa v2 the default foundation for omise?

Status summary: **conditionally accepted** — 11 of the 14 spike proofs
verified live; the three Stripe-dependent proofs (webhook truth, webhook
idempotency, live payment states) are built but unverified pending Stripe test
credentials. The gate does not close until those drills run.

Guiding principle (from the playbook): *Medusa wins when the commerce model is
standard; a custom stack wins when the operational model is the product.*

Environment for all evidence below: Medusa **2.18.0**, Node 20.19.1,
Postgres 16 (Docker, :5442), **no Redis**, Yarn 4 workspaces, Next 16 storefront.

## Decision gate

1. **Coverage — ≥80% of a standard custom store without fighting abstractions?**
   **Yes.** [verified] Catalog, options/variants, region-scoped pricing
   (EUR/USD), carts with authoritative totals (2×$15 → $30 came from the
   backend), shipping options, payment sessions, order placement, and a full
   admin came out of the box. The custom storefront consumed all of it through
   the store API + publishable key with zero backend patches. Friction total:
   one CLI prompt that ignored a flag, and type-inference quirks in
   `createStep` — cosmetic.

2. **Upgrade safety — custom attributes/workflows without core patches?**
   **Yes.** [verified] The `made_to_order` module (own table, generated
   migration), `defineLink` to core Product (link table owned by us), custom
   admin route, admin widget, and the review workflow all live in `src/` —
   `node_modules` untouched. Framework upgrades ride `yarn up`.

3. **Payment providers replaceable per market?**
   **Architecturally yes, live-verified partially.** [wip] Providers are
   modules registered per-region (US region runs `pp_system_default` today;
   Stripe registers env-gated as `pp_stripe_stripe`). The storefront picks a
   provider per cart region at checkout. Live Stripe flow pending credentials.

4. **CR gateway without gateway logic in the storefront?**
   **Design says yes; unproven.** [todo] Payment sessions are initiated
   server-side; provider-specific UI is isolated to one component
   (`stripe-payment.tsx`). An ONVO/Tilopay provider = one custom payment
   provider module in the backend + one payment component — same seam Stripe
   uses. Verify when `market-cr` is built (SINPE Móvil flows are the real test).

5. **Admin extensible enough for client needs?**
   **Yes.** [verified] Custom route (`/admin/products/:id/lead-time`) exercised
   end-to-end; product-page widget compiles and ships with the dashboard
   (visual pass pending browser session). Widget zones + UI routes + the
   `@medusajs/ui` kit cover the common "client-specific admin view" asks.

6. **Per-client independent deploys?**
   **Yes.** [verified] Two independent processes with separate env and
   independent production builds (`medusa build` 14s, `next build` clean). No
   shared state beyond the DB each client owns. AWS proposal:
   `docs/architecture/aws-deployment.md` (storefront on Amplify Hosting,
   Medusa on ECS Fargate + RDS, per-client isolation).

7. **What breaks for produce distribution?**
   [assessed, not built] Standard parts survive (units-as-variants, frequent
   price updates via admin/API). The hard parts are **post-placement total
   mutation** (variable weight → needs authorize-then-capture, which the
   Stripe provider supports via `capture:false` + `amount_capturable_updated`,
   plus order-edit flows that need a dedicated spike), **order windows /
   delivery zones / route planning / packing lists** (nothing in Medusa —
   custom modules, which is fine, or a sign the operational model is the
   product). Playbook stance stands: evaluate produce only after the boutique
   foundation, and keep a custom backend on the table for it.

8. **What would Shopify headless make easier?**
   Faster first sale for a purely standard US store: hosted checkout/PCI,
   mature fraud tooling, app ecosystem. It loses on exactly our differentiators:
   client-owned infrastructure, custom admin workflows (review queues, lead
   times), country packs where Shopify Payments doesn't reach (SINPE Móvil in
   CR), and no per-module code ownership. When a client fits Shopify, the
   playbook already says to tell them so and sell setup + retainer instead.

9. **What would force a fully custom backend?**
   When the order lifecycle diverges from "cart → payment → fulfillment"
   fundamentally (produce ops with routes/windows as the core product), or
   when a compliance regime (CR e-invoicing v4.4) must sit inside the
   transaction path rather than beside it. Neither applies to the boutique
   reference.

10. **Verdict: Medusa as default foundation?**
    **Yes, conditionally.** Adopt for standard-commerce clients (boutique/
    jewelry profile). Two re-check points before the gate fully closes:
    (a) live Stripe drills — webhook-as-truth, duplicate-webhook idempotency,
    failed payment — currently **unproven**; (b) a produce-specific spike
    before promising that vertical on Medusa.

## Redis decision (spike scope)

Not needed for development — verified: with no `REDIS_URL`, Medusa boots with
in-memory fallbacks (log evidence: "fake redis instance", "Local Event Bus
installed", "Locking module: in-memory") and events/subscribers/workflows all
executed correctly (order.placed → review flag). **Before real production
orders**: write the Redis decision record per the brief's checklist (durable
events, workflow retries, server/worker split, locking, measured caching).

## Evidence log

- Store API: 4 seeded products, USD calculated prices after creating the US
  region via admin API.
- Cart truth: line add via API → backend totals (30 usd for 2×15).
- Orders: three live orders placed through the full store checkout API with
  `pp_system_default`; workflow flagged the €1210 order
  (`metadata.review_status = pending_review`), left €710/€30 untouched.
- Integration tests: 3/3 pass (`high-value-review.spec.ts`) against throwaway
  DBs provisioned by `medusaIntegrationTestRunner`.
- White-label: `STOREFRONT_BRAND=verde` → different name/colors/lang off the
  same backend, same build.
- Builds: `medusa build` and `next build` both green, independent.

## Unproven (blocked on Stripe test credentials)

- Webhook as source of truth (closed-tab payment still lands the order).
- Duplicate/out-of-order webhook idempotency.
- Failed-payment path and payment-state tests.
- Refund / partial-refund behavior.
