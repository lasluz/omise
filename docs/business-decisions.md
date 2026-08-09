# Business and operational decisions

> Commercial, fiscal and process decisions. Architectural decisions live in
> numbered records under `docs/adr/` — see [`decisions.md`](decisions.md).
>
> These are here because they are not architecture: they would not change if we
> rewrote the system in another framework, but they do constrain what we build.

---

## Payout frequency: weekly

**Decision:** weekly payouts from ONVO, not daily.

**Rationale:** ONVO charges roughly **$3 per payout, not per sale**. Daily
payouts cost about $90/month in transfer fees alone — for a business at this
volume that is pure loss. Weekly is a reasonable cash-flow compromise.

**Consequence:** money lands in the business account up to seven days after the
sale. Pablo needs to know this; it affects how he plans purchasing at CENADA.

---

## ONVO account ownership: the client, always

**Decision:** the merchant account is opened in the name of **Notorious
Fruits**, under the **business's tax ID**, settling to the **business's bank
account**. The developer is never the account holder and never receives client
funds.

**Rationale:** this is a legal and tax position, not a preference.

- Tax withholdings — VAT and the **1.77% income tax withholding** — are
  reported against the **account holder's** tax ID. An account in the
  developer's name would make the client's revenue legally the developer's
  income before the tax authority.
- ONVO is registered with **SUGEF**, and anti-money-laundering regulation
  specifically targets third parties receiving funds on someone else's behalf.
- **Chargebacks land on the account holder.**

**Consequences:**

- The developer holds only three credentials: publishable key, secret key and
  webhook signing secret. Never the account.
- **Production keys (`onvo_live_`) come exclusively from the client's account**
  and never enter the repository.
- Sandbox keys are staged — developer's account first to unblock work, then the
  client's before go-live. The technical detail is in
  [ADR-0005](adr/0005-payment-gateway-onvo.md).

---

## Credit terms for tier customers

**Decision:** regular and especial customers pay on **15–30 day credit**,
arranged directly with Pablo. They do not pay through the storefront.

**Consequence:** there is **no accounts receivable in the system** — no due
dates, no payment terms, no aging. Pablo tracks it outside. Building it is a
change order. See [ADR-0010](adr/0010-tier-customers-order-via-admin.md).

---

## Electronic invoicing: out of MVP scope

**Decision:** Costa Rica's v4.4 electronic invoicing is **not implemented in
phase one**.

**Rationale:** e-invoicing v4.4 is mandatory and introduced 146 technical
changes to the XML schema. It needs cryptographic keys from the tax authority,
CABYS codes per product, CIIU codes for both parties, and integration with a
certified provider. **CABYS classification also determines VAT treatment**, so
an error is a tax problem rather than a bug. This is a compliance project, not
a feature.

**Consequences:**

- The data model is shaped now to accommodate what invoicing will need — CABYS
  code, unit of measure, customer tax ID, activity code — so the future
  integration is a connection rather than a rewrite. **These fields are not yet
  added**; this is a design intent, not a completed task.
- CABYS classification is the **client's accountant's responsibility**. It is
  also the blocker on [ADR-0012](adr/0012-iva-rate-is-a-development-fixture.md).

---

## Scope

### In scope for the MVP

Public catalog with search and category filters · guest cart and single-screen
checkout · ₡20,000 minimum · IVA shown separately · free shipping · four
provinces · three pricing tiers with historical price integrity · the Precios
admin screen · **ONVO payment at checkout** (SINPE and card), with the order
arriving already paid and moving `PENDING → DELIVERED` (ADR-0015).

> Previously listed here: an *order review queue* with a five-state operational
> machine, *payment after approval*, and a *manual payment link over WhatsApp*.
> All three are superseded by ADR-0015 — the client rejected owner approval as
> defeating the purpose of an online store.

### Out of scope — do not build without a written change order

Electronic invoicing (Hacienda) · CABYS classification · cost and margin
tracking · accounts payable and receivable · customer accounts with order
history · promotions, coupons and discounts · map-based delivery routing ·
native mobile apps · product photography · marketing and SEO.

If a task drifts toward any of these, stop and flag it.

---

## Branching model

**Decision:** `staging` is the integration branch and the repository default.
`main` is production and is only updated by pull request from `staging`.

Every task gets its own branch off the latest `staging`, prefixed `feature/`,
`fix/` or `chore/`. Pull requests target `staging`, never `main`.

**Rationale:** consistent with the team's other projects, and it lets verified
work accumulate before reaching production.

**Consequence and current limitation:** server-side branch protection is
**not active**. GitHub gates it behind a paid plan for private repositories
(`lasluz` is on the Free plan), so `main` is protected only by a versioned
`pre-push` hook in `.githooks/` plus `staging` being the default branch. The
hook is bypassable with `--no-verify` and only exists in clones that ran
`yarn install`. Buying GitHub Team (~$8/month for two people) is what makes
this real; until then the model depends on discipline.

Setup and conventions are documented in the README.
