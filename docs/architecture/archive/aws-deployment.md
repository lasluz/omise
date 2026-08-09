---
status: superseded
superseded-by: docs/adr/0011-hosting-railway.md
date: 2026-08
---

# AWS deployment architecture (proposal) — SUPERSEDED

> **SUPERSEDED by [ADR-0011](../../adr/0011-hosting-railway.md): hosting is
> Railway.** AWS with this architecture costs ~$720–1,100/year, far beyond the
> project's budget.
>
> **Do not build from this document.** It is kept for one section that still
> holds and shaped the Railway decision: *why Medusa cannot run on AWS Amplify*
> — it is a long-running Node process, not a Lambda. That constraint is what
> rules out every serverless host, Railway included for the backend service
> shape.
>
> Nothing here was ever provisioned, and nothing in the codebase is coupled to
> AWS — no SDK, no Terraform, no Amplify config.

Status: **proposal** — written during the spike; nothing here is provisioned.
Per-client isolation is the rule: each client gets their own deployment,
database, domain, storage, and payment credentials. No multi-tenant control
plane.

## Reference: what platru already proved on AWS

The sibling platru project (same owner/account conventions) deploys two
Next.js apps on **Amplify Hosting** with Cognito auth, RDS Postgres, and
Amplify Gen2 scheduled Lambdas. Conventions worth reusing verbatim:

- `.amplify-runtime-env` + `amplify-write-env.sh` — env names checked in,
  values injected at build, `# required` annotations fail the build early.
- Never cache `node_modules` in Amplify builds; cache `~/.cache/yarn` only.
- `NODE_OPTIONS=--max-old-space-size=8192` for `next build`.
- CI: blocking `build` + unit tests, non-blocking lint/e2e-smoke,
  `concurrency: cancel-in-progress`.
- Per-branch env vars; canonical hosts (never apex → www redirects on
  auth/POST paths).

## Why omise diverges: Medusa is a long-running server

Amplify Hosting runs SSR as Lambda — fine for the **storefront**, wrong for
**Medusa** (persistent Node process, long-lived workflows, webhook endpoints,
admin SPA served from the same process). So the two apps deploy differently:

```
Route 53 (client domain)
├── storefront.<client>.com  → Amplify Hosting (Next.js SSR)   ← platru pattern
└── commerce.<client>.com    → ALB → ECS Fargate (Medusa)
                                     ├── service: medusa server (HTTP + admin)
                                     └── service: medusa worker (jobs/subscribers) — when Redis lands
    RDS PostgreSQL (per client, own instance or at minimum own database)
    S3 (product media, via Medusa file module provider)
    Secrets Manager (DATABASE_URL, JWT/COOKIE secrets, Stripe keys)
    CloudWatch (logs) + Sentry (errors)
    ElastiCache Redis — deferred; see the Redis decision record (required
    before real production orders)
```

- The storefront-on-Amplify choice is provisional; CloudFront + the same ECS
  cluster is the fallback if Amplify's Lambda model fights Next 16 or the
  checkout latency budget. Decide with a real client deploy, not in the spike.
- platru has an already-written (never used) ECS Fargate Terraform module
  (`infra/terraform/modules/worker/`) — a starting point for the Medusa
  service definition, not a dependency. Copy patterns, not code.

## Environments

Per client: `staging` + `production`, each with its **own database** from day
one (platru's shared staging/prod RDS is a documented wart we do not inherit).

## Open items (blocking first real deploy, not the spike)

- [ ] Redis decision record (workflow durability, event bus, locking) — the
      brief's checklist applies verbatim.
- [ ] Medusa build artifact: container image built in CI (Dockerfile,
      `medusa build`), pushed to ECR.
- [ ] Migration strategy: `medusa db:migrate` as an ECS one-off task before
      each deploy (mirrors platru's migrate-before-build).
- [ ] Admin hosting: served by the Medusa service at `/app` (default) vs
      built statically — default until a reason appears.
- [ ] Cost model per client (Fargate + RDS + Amplify ≈ baseline monthly infra
      that the retainer must cover).
