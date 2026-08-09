---
status: accepted
date: 2026-08
supersedes: docs/architecture/archive/aws-deployment.md
---

# ADR 0011 — Hosting: Railway

## Context

Medusa is a **long-running Node process** — persistent server, long-lived
workflows, webhook endpoints, admin SPA served from the same process. It cannot
run on a serverless host. The storefront is ordinary Next.js SSR and could run
almost anywhere.

The accelerator's original target was AWS, documented in
`docs/architecture/archive/aws-deployment.md` (Amplify for the storefront, ECS
Fargate + ALB + RDS + ElastiCache for Medusa). Nothing was ever provisioned.

## Decision

**Railway** for the backend, Postgres and Redis.

## Alternatives considered

| Option | Annual cost | Why not |
|---|---|---|
| AWS (Fargate + ALB + RDS + ElastiCache) | ~$720–1,100 | Far beyond budget for one client |
| VPS with Docker Compose | ~$80 | Shifts backups, patching and monitoring onto a developer with no sysadmin experience and no retainer covering it |
| Render | comparable | No decisive advantage over Railway |
| **Railway** | **~$240–320** | Managed Postgres and Redis with backups, automatic restarts, Git-based deploys |

The delta over a bare VPS is roughly $14/month — cheap for not owning backups
and uptime.

## Consequences

- **Railway bills by usage with no automatic cap.** Spending limits and alerts
  must be configured on day one. Monthly cost is variable, not fixed.
- **Image storage needs an external home.** The AWS plan assumed S3 via
  Medusa's file provider; Railway's filesystem does not persist across
  deploys, so product photos need S3, R2 or Backblaze.
- Migrations run as a release step (`medusa db:migrate`) before the new
  version starts.
- Redis becomes available, which unblocks
  [ADR-0014](0014-redis-required-before-production.md).
- Nothing in the codebase was ever coupled to AWS — no SDK, no Terraform, no
  Amplify config — so this decision costs nothing to adopt.

## Supersedes

`docs/architecture/aws-deployment.md`, moved to
`docs/architecture/archive/aws-deployment.md` and marked superseded. It is kept
for its reasoning about why Medusa cannot run on Amplify, which still holds.
