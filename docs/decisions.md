# Decision index

> **This file is an index. It holds no rationale.**
>
> Every architectural decision lives in its own numbered record under
> `docs/adr/`. One decision per file, so two people and their agents can add
> records in parallel without fighting over one document, and so a decision can
> be cited by a stable id (`ADR-0006`) rather than by a section that moves.
>
> Commercial and operational decisions — payouts, account ownership, scope,
> branching — live in [`business-decisions.md`](business-decisions.md).
>
> **Adding a decision:** create `docs/adr/00NN-kebab-title.md` with
> `status` and `date` frontmatter, then add one row here. Never delete a
> record — supersede it and say which one replaces it.

## Statuses

| Status | Meaning |
|---|---|
| `accepted` | Decided and reflected in the code |
| `accepted, not implemented` | Decided; the code does not do this yet |
| `accepted — BLOCKS PRODUCTION` | Decided; must be resolved before real orders |
| `superseded` | Replaced; kept for the reasoning |

## Records

| # | Title | Status | One line |
|---|---|---|---|
| [0001](adr/0001-medusa-decision.md) | Medusa v2 as the commerce foundation | `accepted` | Gate closed; the Stripe drill criterion is superseded |
| [0002](adr/0002-pablo-price-integrity.md) | Historical price integrity, applied tier, price audit | `accepted` | An order keeps the price it was bought at, forever |
| [0003](adr/0003-pablo-onvo-charge-moment.md) | ONVO charge moment: approve, then pay | `accepted` | No charge at checkout; payment opens after Pablo approves |
| [0004](adr/0004-stock-model-not-order-cycles.md) | Stock with an availability toggle, not order cycles | `accepted` | Held inventory, on/off per product, no unit counting |
| [0005](adr/0005-payment-gateway-onvo.md) | Payment gateway: ONVO Pay | `accepted` | Lowest SINPE commission; Stripe cannot serve Costa Rica |
| [0006](adr/0006-onvo-as-medusa-payment-provider.md) | ONVO as a Medusa `AbstractPaymentProvider` | **`accepted, not implemented`** | 2–3 days of work; until then Medusa shows every order unpaid |
| [0007](adr/0007-sinpe-primary-method-on-payment-page.md) | SINPE primary, chosen on the payment page | `accepted` | Method selection is post-approval, never at checkout |
| [0008](adr/0008-payment-page-route-and-token.md) | Payment page route and access token | `accepted` | `/pedido/:token/pagar` with a 256-bit opaque token |
| [0009](adr/0009-units-of-sale-as-variants.md) | Units of sale are product variants | `accepted` | Definitive unit list still pending client confirmation |
| [0010](adr/0010-tier-customers-order-via-admin.md) | Tier customers order through the Admin | `accepted` | Only hogar pricing is public; wholesale is manual, on credit |
| [0011](adr/0011-hosting-railway.md) | Hosting: Railway | `accepted` | Supersedes the AWS proposal; ~$240–320/year |
| [0012](adr/0012-iva-rate-is-a-development-fixture.md) | The IVA rate is a development fixture | **`BLOCKS PRODUCTION`** | CABYS classification decides 1% vs 13% per product |
| [0013](adr/0013-minimum-order-pre-tax.md) | Minimum order ₡20,000 on the pre-tax subtotal | `accepted` | Confirmed pre-IVA by the client |
| [0014](adr/0014-redis-required-before-production.md) | Redis required before real orders | **`BLOCKS PRODUCTION`** | In-memory event bus loses payment webhooks on restart |
| [0016](adr/0016-product-catalog-data-model.md) | Catalog data model for the real client catalog | `accepted` | Medusa owns the product; one table owns the CABYS classification |

## Blocking production

Two records must be resolved before real orders are accepted:
[ADR-0012](adr/0012-iva-rate-is-a-development-fixture.md) (VAT treatment per
product) and [ADR-0014](adr/0014-redis-required-before-production.md) (durable
events and workflows).

[ADR-0006](adr/0006-onvo-as-medusa-payment-provider.md) is not a production
blocker in the same sense — it is decided work that has not been done, and it
is on the critical path to taking any payment at all.

## Open questions

Not yet decided. Each needs the client.

- **Unit of sale for celery** — see [ADR-0009](adr/0009-units-of-sale-as-variants.md)
- **Definitive list of units** actually sold — see [ADR-0009](adr/0009-units-of-sale-as-variants.md)
- **Whether this taxpayer may apply the reduced rate at all** — eligibility is
  not automatic from the CABYS code; if the answer is no, everything goes to
  13%. Still the accountant's call, see
  [ADR-0012](adr/0012-iva-rate-is-a-development-fixture.md)
- **Route terms and conditions** — client to author
- **Whether the client records purchase costs** — prerequisite for any margin analytics
- **Prices shown VAT-inclusive or VAT-exclusive** — display only, does not affect the price snapshot

Resolved since: **CABYS classification per product** — the client's accountant
delivered the codes and rates for 176 products, now loaded and driving the IVA
brackets ([ADR-0016](adr/0016-product-catalog-data-model.md)). Two products the
client sells are still waiting on a code.

Resolved in the 2026-08 reconciliation, previously listed here as open: the
four delivery provinces (San José, Alajuela, Cartago, Heredia — confirmed and
enforced in code) and whether the minimum is pre- or post-IVA
([ADR-0013](adr/0013-minimum-order-pre-tax.md)).
