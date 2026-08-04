---
status: in-progress
---

# ADR 0001 — Is Medusa v2 the default foundation for omise?

Status: **in progress** — being answered by the technical spike. Do not treat
Medusa as permanently selected until every question below has an
evidence-backed answer.

Guiding principle (from the playbook): *Medusa wins when the commerce model is
standard; a custom stack wins when the operational model is the product.*

## Decision gate

1. **Coverage** — Does Medusa cover ≥80% of a standard custom-store
   implementation without fighting its abstractions?
   - _Pending._
2. **Upgrade safety** — Are custom product attributes and workflows
   upgrade-safe (modules/links/workflows only, no core patches)?
   - _Pending._
3. **Provider replaceability** — Can payment providers be swapped per market
   (Stripe for `market-us`, ONVO/Tilopay for `market-cr`)?
   - _Pending._
4. **CR gateway feasibility** — Can a Costa Rican provider be integrated
   without gateway logic leaking into the storefront?
   - _Pending._
5. **Admin extensibility** — Can Medusa Admin be extended enough for common
   client needs (widgets, UI routes, custom fields)?
   - _Pending._
6. **Per-client deploys** — Can each client be deployed and maintained
   independently (no shared control plane)?
   - _Pending._
7. **Produce breakage** — Which Medusa assumptions break for produce
   distribution (units, variable weight, order windows, partial capture,
   route planning)?
   - _Pending._
8. **Shopify comparison** — What would be easier with Shopify headless, and
   does it matter for our client profile?
   - _Pending._
9. **Custom-backend triggers** — Which requirements would force a fully
   custom backend?
   - _Pending._
10. **Verdict** — Is Medusa still the recommended default foundation?
    - _Pending._

## Evidence log

(Filled in as spike phases complete — exact commands, versions, behaviors.)

- Medusa 2.18.0, Node 20.19.1, Postgres 16 (docker, :5442), no Redis.
