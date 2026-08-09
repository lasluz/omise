---
status: accepted — BLOCKS PRODUCTION
date: 2026-08
---

# ADR 0014 — Redis is required before accepting real orders

> **BLOCKS PRODUCTION.** [ADR-0001](0001-medusa-decision.md) required this
> record to exist before real orders are accepted. This is it.

## Context

Development runs with **no Redis**, deliberately and successfully. With no
`REDIS_URL`, Medusa falls back to an in-memory event bus, in-memory workflow
engine and in-memory locking:

```
"fake redis instance" · "Local Event Bus installed" · "Locking module: in-memory"
```

Everything works: `order.placed` fires, the tier snapshot is written, the
operational flow initialises, the review flag runs. Verified live and by 27
integration tests.

## Why that stops being acceptable in production

The in-memory fallbacks are **not durable**. A restart — a deploy, a crash, an
OOM kill — loses whatever was in flight:

- **Events are lost, not retried.** An `order.placed` in flight during a deploy
  means an order with no tier snapshot and no `PENDING_REVIEW` state: it never
  appears in Pablo's review queue.
- **Workflows do not survive.** The price-update workflow uses compensation to
  roll back partial failures ([ADR-0002](0002-pablo-price-integrity.md)); with
  an in-memory engine, a restart mid-workflow leaves prices half-updated with
  the compensation record gone.
- **Locking is per-process**, so it stops working the moment there is more than
  one instance.
- **Payment webhooks are asynchronous.** SINPE confirmation arrives out of band
  ([ADR-0007](0007-sinpe-primary-method-on-payment-page.md)). Dropping a
  payment event means a paid order that the system still shows as unpaid.

That last one is the decisive argument: it costs real money and real trust.

## Decision

**Redis is required before real orders are accepted.** It is provisioned as a
managed Railway service ([ADR-0011](0011-hosting-railway.md)).

## Open questions to settle when implementing

- [ ] **Separate worker process?** Medusa supports splitting server and worker
      (`workerMode`). Needed once subscribers and jobs should not compete with
      HTTP traffic — probably not at Pablo's volume, but decide explicitly.
- [ ] **Retry policy** for failed events and workflow steps.
- [ ] **Caching**: only if measurement shows it is needed. Not by assumption.
- [ ] Expected traffic and concurrency — currently unmeasured.
- [ ] Redis persistence configuration and what a Redis outage does to the app.

## Consequences

- Adds a managed service to the monthly bill, already inside the Railway
  estimate.
- The local development story does not change: no Redis locally stays correct
  and is documented in the README.
