# @omise/commerce — Medusa v2 backend

The commerce system of record: products, variants, pricing, inventory,
customers, carts (authoritative totals), promotions, payments, orders, and the
admin. The storefront never recreates any of this.

## Local development

```bash
# from the repo root
docker compose -f docker-compose.dev.yml up -d   # Postgres on :5442
yarn install
cp apps/commerce/.env.example apps/commerce/.env  # dev defaults, boots as-is

cd apps/commerce
npx medusa db:migrate        # migrations + migration-scripts (initial seed)
npx medusa user -e you@example.com -p <password>  # create an admin user
yarn dev                     # API on :9000, Admin on :9000/app
```

No Redis in development — Medusa logs that it falls back to in-memory event
bus and workflow engine. That is deliberate; the production Redis decision is
a separate ADR that must exist before real orders are accepted.

## Loading the client's catalog

Order matters: the catalog hangs off the region, sales channel and tax region
the produce seed creates.

```bash
npx medusa exec ./src/scripts/seed-pablo-produce.ts      # region, tiers, delivery
npx medusa exec ./src/scripts/import-cabys-catalog.ts    # the 178 real products
```

The import is idempotent — run it again after the accountant sends a correction
and it updates in place instead of duplicating. It also syncs the per-product
IVA brackets (ADR-0012), so **there is no separate tax step to remember**;
`seed-pablo-tax-fixture.ts` still exists as a standalone entry point to the same
sync.

Products land with **no price and in `draft`**. That is the design: the price is
the owner's to enter in the Admin, and Medusa's Store API does not return drafts,
so a priceless product cannot reach the storefront by accident.

To regenerate `data/cabys-source.json` from a new spreadsheet:

```bash
node ./scripts/cabys-xlsx-to-json.mjs "<path to the .xlsx>"
```

## Tests

```bash
DB_USERNAME=omise DB_PASSWORD=omise DB_HOST=localhost DB_PORT=5442 yarn test
```

Integration tests boot the full app against throwaway databases the runner
creates on that Postgres server (`integration-tests/http/`). Stripe
payment-state tests (webhook idempotency, failed payment) are pending Stripe
test credentials — see docs/adr/0001.

## Extension points used here

- `src/modules/` — custom modules (never patch `@medusajs/*` packages)
- `src/links/` — module links joining custom models to core ones
- `src/api/` — custom API routes
- `src/admin/` — admin widgets & UI routes
- `src/workflows/` — custom commerce workflows
- `src/subscribers/` — event handlers
