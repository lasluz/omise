# omise（お店）— white-label commerce foundation

A reusable foundation for launching **custom-branded e-commerce implementations**:
a fully custom Next.js storefront per client, one reusable Medusa commerce
backend, replaceable payment/tax/invoicing providers per market, and isolated
infrastructure per client. This is an **accelerator for client projects**, not a
multi-tenant SaaS — each client gets their own deployment, database, domain,
and payment account.

Current status: **technical spike** — validating Medusa v2 against the
decision gate in `docs/adr/0001-medusa-decision.md` before committing to it as
the default foundation.

## Layout

```
apps/
  commerce/     ← Medusa v2 backend + admin (the commerce system of record)
  storefront/   ← custom Next.js storefront (presentation only, no commerce truth)
packages/       ← shared packages appear here as they earn their existence
docs/
  adr/          ← architecture decision records
  architecture/ ← deployment + system design
  research/     ← reference material (business playbook, project brief)
sales/          ← client-delivery templates (discovery, proposal, out-of-scope)
```

## Architectural boundaries (non-negotiable)

- **Medusa owns commerce truth**: products, variants, pricing, inventory,
  carts, authoritative totals, payments, orders. The storefront never
  recreates any of it.
- **The payment webhook is the source of truth** for payment state — never the
  browser redirect. Webhooks are signature-verified and idempotent.
- **The merchant account belongs to the client.** We hold only publishable
  key, secret key, and webhook signing secret — test keys during development,
  never committed.
- **Markets are per-country packs** (`market-us`, `market-cr`, …), never a
  single "LATAM".

## Local development

```bash
docker compose -f docker-compose.dev.yml up -d   # Postgres on :5442
yarn install
# see apps/commerce/README.md and apps/storefront/README.md for the rest
```

Node ≥ 20, Yarn 4 (shipped in `.yarn/releases`, so any `yarn` on PATH — even
Yarn 1 — delegates to it; no corepack needed, which matters on Node ≥ 25 where
corepack is no longer bundled). No Redis in development — Medusa falls back
to in-memory event bus and workflow engine; the production Redis decision is
deferred to a dedicated decision record before real orders are accepted.

## Branching model

- **`staging`** is the integration branch and the repository default. All work
  lands here first.
- **`main`** is production. It is protected: no direct pushes, updated only by
  pull request from `staging`.

Every task gets its own branch off the latest `staging`:

```bash
git checkout staging && git pull origin staging
git checkout -b feature/cart-quantity-stepper
```

| Prefix | Use |
|---|---|
| `feature/` | New functionality |
| `fix/` | Bug fixes |
| `chore/` | Tooling, config, dependencies, docs |

Open the pull request **into `staging`**, never into `main`. Promoting
`staging` to `main` is a deliberate, separate release step.

`yarn install` points `core.hooksPath` at `.githooks/`, whose `pre-push` hook
refuses any push to `main`. Treat it as a seatbelt, not a lock: `--no-verify`
bypasses it and it only exists in clones that ran an install. Server-side
branch protection is the real enforcement, and on a private repo GitHub gates
it behind a paid plan — until that is bought, this hook plus `staging` being
the default branch is what stands between a tired developer and production.
