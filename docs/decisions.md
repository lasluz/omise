# Architecture Decisions

> A record of decisions made and why. Prevents re-litigating settled questions and lets any new developer or agent understand the reasoning without reconstructing it.
>
> Format: date · decision · alternatives considered · rationale · consequences.

---

## 2026-08 — Payment gateway: ONVO Pay

**Decision:** ONVO Pay as the sole payment gateway.

**Alternatives considered:** Tilopay, GreenPay, BAC Credomatic, PayPal, Stripe.

**Rationale:** Lowest SINPE Móvil commission on the market (1.5% vs. Tilopay's 2%), no monthly or setup fee, modern REST API with sandbox and JS SDK, embedded checkout. BAC has a better card rate but requires bank affiliation and a setup fee that isn't justified at this volume. Stripe does not support merchants in Costa Rica.

**Consequences:** The Medusa payment provider must be written from scratch — no official ONVO plugin exists.

---

## 2026-08 — SINPE Móvil as the primary payment method

**Decision:** SINPE Móvil is visually dominant and preselected at checkout. Card is the secondary option.

**Rationale:** ~76% of Costa Rican adults use SINPE Móvil. On a ₡25,000 order, card costs roughly 3× what SINPE costs. Visual hierarchy shifts volume toward the cheaper method without removing customer choice.

**Consequences:** SINPE Móvil is asynchronous — it requires an intermediate awaiting-payment state with a timeout. Partial capture (authorize one amount, capture less) works on card only.

---

## 2026-08 — Payout frequency: weekly

**Decision:** Weekly payouts, not daily.

**Rationale:** ONVO charges ~$3 per payout, not per sale. Daily payouts cost ~$90/month in transfer fees alone.

---

## 2026-08 — ONVO account ownership

**Decision:** The merchant account is opened in the name of Notorious Fruits, under the business's tax ID, settling to the business's bank account. The developer is never the account holder and never receives funds.

**Rationale:** Tax withholdings (VAT and the 1.77% income tax withholding) are reported against the account holder's tax ID. If the account were in the developer's name, that revenue would legally be the developer's income before the tax authority. ONVO is also registered with SUGEF, and anti-money-laundering regulation specifically targets third parties receiving funds on someone else's behalf. Chargebacks likewise land on the account holder.

**Consequences:** The developer needs only three credentials: publishable key, secret key, and webhook signing secret. Test keys (`onvo_test_`) may belong to the developer's account; production keys (`onvo_live_`) must come from the client's account.

---

## 2026-08 — Business model: stock, not order cycles

**Decision:** Standard e-commerce with inventory tracking.

**Alternative considered:** Order cycles with a purchase window, consolidated market shopping list, and post-purchase reconciliation.

**Rationale:** The cycle model assumed the business sold first and bought afterward. The client confirmed he has a warehouse, holds inventory, gets roughly a week of price stability from suppliers, and updates prices once or twice a week. That removes the need for cycles, market lists, partial capture for short-fills, and store credit.

**Consequences:** Substantially simplifies scope and makes a standard commerce framework a good fit.

---

## 2026-08 — Framework: Medusa v2

**Decision:** Medusa v2 as the commerce backend.

**Alternative considered:** Custom Next.js + Supabase build.

**Rationale:** With a standard stock model, Medusa natively handles catalog, variants, cart, orders, and admin. The Admin covers much of the order and product management work. Units of sale (kilo, rollo, malla, bandeja) and pricing tiers map cleanly onto variants, customer groups, and price lists.

**Trade-off accepted:** the ONVO payment provider must be written by hand, infrastructure is heavier than a serverless stack, and there is a learning curve.

**Consequences:** The backend is a persistent Node process. It cannot run on AWS Amplify — it requires a container, Postgres, and Redis running continuously.

---

## 2026-08 — ONVO registered as a Medusa AbstractPaymentProvider

**Decision:** ONVO is registered as a native Medusa payment provider, extending `AbstractPaymentProvider`.

**Alternative considered:** Handling payments outside Medusa's model with custom logic.

**Rationale:** If it sits outside, the Medusa Admin shows every order as unpaid permanently, financial reconciliation lives in a parallel system, and every future money-touching feature has to be built against two sources of truth. That's 2–3 days of work now versus permanent debt.

**Consequences:** Requires implementing Medusa's full contract: authorize, capture, refund, payment sessions, and webhooks. Additional benefit: the provider becomes reusable for future Costa Rican clients.

---

## 2026-08 — Hosting: Railway

**Decision:** Railway for the backend, Postgres, and Redis.

**Alternatives considered:** AWS (Fargate + ALB + RDS + ElastiCache), a VPS with Docker Compose, Render.

**Rationale:** AWS with that architecture costs ~$720–1,100/year, far beyond budget. A VPS costs ~$80/year but shifts backups, patching, and monitoring onto the developer — who has no server administration experience and no monthly retainer covering that work. Railway lands around $240–320/year and includes managed Postgres and Redis with backups, automatic restarts, and Git-based deploys. The delta versus a VPS is roughly $14/month.

**Consequences:** Railway bills by usage with no automatic cap. Spending limits and alerts must be configured on day one. Monthly cost is variable, not fixed.

---

## 2026-08 — Branching model

**Decision:** `staging` is the integration branch and the repository default. `main` is production and is only updated via PR from `staging`.

**Rationale:** Consistent with the team's other projects. Allows verified work to accumulate before reaching production.

---

## 2026-08 — Electronic invoicing: out of MVP scope

**Decision:** Electronic invoicing is not implemented in phase one.

**Rationale:** Costa Rica's v4.4 e-invoicing is mandatory and introduced 146 technical changes to the XML schema. It requires cryptographic keys from the tax authority, CABYS codes per product, CIIU codes for both parties, and integration with a certified provider. CABYS classification for produce determines VAT treatment, so an error is a tax problem, not a bug. This is a compliance project, not a feature.

**Consequences:** The data model is designed now to accommodate the fields invoicing will need — CABYS code, unit of measure, customer tax ID, activity code — so the future integration is a connection rather than a rewrite. CABYS classification is the client's accountant's responsibility.

---

## Open decisions

- Unit of sale for celery (unconfirmed with the client)
- Which four provinces exactly are served
- Route terms and conditions content (client to author)
- Whether the client will record purchase costs — a prerequisite for any margin analytics
