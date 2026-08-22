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

### Ports

| Service | Port | Set by |
|---|---|---|
| Medusa backend (API + Admin at `/app`) | `9000` | Medusa default; `PORT` overrides |
| Storefront | `8000` | `next dev -p 8000` in the storefront `package.json` |
| Postgres | `5442` | `docker-compose.dev.yml` |

These are the numbers every document, `.env.example` and CI job assumes. The
storefront port is not a preference: `STORE_CORS` is pinned to `:8000` and the
backend rejects a browser request from anywhere else.

**If port 9000 is already taken**, Medusa fails to start with
`EADDRINUSE: :::9000`. There are two different causes and only one of them has
a cheap fix.

*A VPN holding the wildcard bind.* Medusa binds all interfaces by default, so
a VPN client occupying `0.0.0.0:9000` collides with it even though loopback is
free. Bind loopback only:

```bash
HOST=127.0.0.1 yarn workspace @omise/commerce dev
```

Still reachable by cloudflared. Confirm it worked — if the error comes back as
`EADDRINUSE: 127.0.0.1:9000`, you have the other case.

*A local proxy actually listening on 9000.* Corporate security proxies
(Zscaler and similar) run a real listener and take loopback with it. Check
what is there:

```bash
netstat -an | grep '\.9000'      # a 100.64.x.x address means a CGNAT proxy
lsof -nP -i:9000                 # may show only clients, not the listener
```

A listener owned by another user does not appear in your `lsof` output, so an
empty result is not proof the port is free. No flag fixes this — the port has
to move.

**Moving the backend off 9000.** Three files have to move together. Changing
one and not the others is a silent failure: the storefront's server-side
fetches go to a port nothing is listening on, and the only symptom is an empty
catalog.

1. `apps/commerce/.env` — add `PORT=9400` (any genuinely free port; check with
   `nc -z 127.0.0.1 9400 || echo free`, because the obvious alternates are
   often taken by the same proxy)
2. `apps/commerce/.env` — add the new origin to `ADMIN_CORS` and `AUTH_CORS`,
   or the Admin at `/app` cannot log in
3. `apps/storefront/.env.local` — `MEDUSA_BACKEND_URL=http://localhost:9400`

All three are local, gitignored files. **Never change the port in
`.env.example`, `AGENTS.md`, the READMEs or CI** — those record the shared
default, and editing them to match one machine breaks the next clone.

## Exposing the backend for payment webhooks

ONVO delivers payment events by POSTing to a public URL, and the webhook — not
the browser redirect — is what marks an order `PAID` (ADR-0003). `localhost` is
not reachable from ONVO's servers, so local webhook work needs a tunnel.

```bash
brew install cloudflared
cloudflared tunnel --url http://127.0.0.1:9000
```

cloudflared prints a generated hostname on startup:

```
https://<random-words>.trycloudflare.com
```

The webhook route is `POST /hooks/onvo`, so the URL to register in the ONVO
dashboard is:

```
https://<random-words>.trycloudflare.com/hooks/onvo
```

**The quick-tunnel hostname is regenerated on every restart.** It is not
reserved and does not survive a `Ctrl-C`. Every time you restart the tunnel you
must re-register the new URL in the ONVO dashboard, or deliveries silently go
to a hostname that no longer exists. If this becomes a daily annoyance, a
*named* tunnel bound to a Cloudflare account and a domain you control gives a
stable hostname and removes the re-registration step entirely.

### Environment variables

Only one variable matters for the webhook:

| Variable | Why |
|---|---|
| `ONVO_WEBHOOK_SECRET` | The shared secret ONVO sends in `X-Webhook-Secret`. Must match the dashboard value exactly. |

Set it to the same value you configure on the ONVO endpoint. While it is blank
the route answers **503** to every delivery and no payment is ever confirmed —
that is deliberate (fail closed), not a bug.

**`STORE_CORS` / `ADMIN_CORS` do not need the tunnel hostname.** CORS is a
browser rule enforced from the `Origin` header on cross-origin requests. An
ONVO webhook is a server-to-server POST with no browser and no `Origin`, and
`/hooks/*` carries no CORS middleware in any case. Add the tunnel hostname to
these only if you intend to load the Admin UI or the storefront *through* the
tunnel in a browser — which is a separate need, and one that costs you the
localhost origins if you replace rather than append.

### If the tunnel comes up but the public URL returns an error

Restrictive corporate networks (VPN or security proxies such as Zscaler or
GlobalProtect) break quick tunnels in two ways:

- **UDP/7844 blocked**, so the QUIC transport fails. cloudflared says
  `Failed to dial a quic connection`. Force the fallback with
  `--protocol http2`.
- **Only one of the four edge connections registers**, and the hostname then
  returns a Cloudflare `403` / *"DNS points to prohibited IP"* page. Requests
  never reach your machine. There is no client-side flag that fixes this — use
  a network without the proxy, or a named tunnel on your own Cloudflare
  account.

Separately, the same VPN client may hold port 9000 itself and stop Medusa from
starting at all — see [Ports](#ports) above.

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
