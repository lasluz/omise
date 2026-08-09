---
status: accepted
date: 2026-08
---

# ADR 0009 — Units of sale are product variants

## Context

Produce sells by different units, and the same product can sell by more than
one at once — tomato by the kilo and by the 2 kg tray. The unit is not
cosmetic: it drives catalog cards, cart lines and quantity steppers.

Three documents disagreed on the list. `decisions.md` and `AGENTS.md` said
kilo / unidad / rollo / **malla** / bandeja; `pablo-vertical-slice.md` said
kg / unidad / **caja** / bandeja / **saco** / rollo. The seed contains caja and
saco and no malla.

## Decision

Units of sale are **product variants** under a `Presentación` option, each with
its own three tier prices — exactly the shape the per-tier price lists need
([ADR-0002](0002-pablo-price-integrity.md)).

**Supported units (union of every source):**

`kilo` · `unidad` · `caja` · `bandeja` · `saco` · `rollo` · `malla`

> **The definitive list is pending client confirmation.** This is the set the
> system supports, not a claim that Pablo sells all seven. Confirming it is a
> prerequisite for loading the real catalog. `malla` is supported but not yet
> present in the seed.

## Consequences

- Variable **final** weight (weigh-on-delivery, settle afterwards) is **not
  modelled**. Fixed weight was confirmed in P3 discovery. If that ever changes
  it becomes an authorize-then-capture plus order-edit workstream — the weakest
  Medusa fit per [ADR-0001](0001-medusa-decision.md).
- The unit string is denormalized onto the order line at purchase time
  (`variant_title`), so historical orders keep the unit they were sold in.
- Catalog cards must display the unit. Today they do not — see
  `docs/spec-catalogo.md`.

## Open

- Unit of sale for celery — unconfirmed with the client.
- Whether `caja` and `saco` survive, and whether `malla` is actually used.
