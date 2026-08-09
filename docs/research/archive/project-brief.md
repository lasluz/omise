---
status: superseded
date: 2026-08
---

# Dev Agent Prompt — White-Label Commerce Platform — SUPERSEDED

> **SUPERSEDED. This is not the brief for Notorious Fruits.**
>
> This is the founding prompt for `omise`, the white-label commerce
> **accelerator**. Notorious Fruits began as a vertical slice inside it and is
> now the actual project. The two have diverged so far that following this
> document will produce the wrong system.
>
> **Do not build from this document.** Concretely, it contradicts current
> reality on:
>
> | This document says | Current decision |
> |---|---|
> | AWS is the default production target | Railway — [ADR-0011](../../adr/0011-hosting-railway.md) |
> | Stripe is the first payment provider | ONVO Pay; Stripe cannot serve Costa Rica — [ADR-0005](../../adr/0005-payment-gateway-onvo.md) |
> | Do not implement the Costa Rica pack or ONVO in phase 1 | Costa Rica and ONVO *are* the project |
> | Build a boutique/jewelry reference store first | Produce distribution, in production |
> | Promotions and customer accounts in the shared core | Both out of scope — `docs/business-decisions.md` |
> | Instrument 14 analytics events from the start | Not in the MVP |
>
> It also references `/Users/milton/Downloads/ecommerce-project-playbook (1).pdf`,
> a path that does not exist on any current machine.
>
> **Where to look instead:** `AGENTS.md` for how to work, `docs/decisions.md`
> for the decision index, `docs/spec-catalogo.md` for the catalog spec.
>
> Kept because it records why Medusa was evaluated rather than assumed, and the
> reusable-vs-client-specific distinction that still guides the repo layout.

You are the lead engineer and product-architecture agent for a new standalone project. This project is **not part of Platru**.

## Context

I am a full-stack TypeScript developer with strong experience in:

- Next.js and React
- React Native
- Node.js
- PostgreSQL and other databases
- AWS and Azure
- Docker and CI/CD

I have been approached at least three times to build e-commerce systems. The requests vary:

1. A business that wants a completely custom storefront.
2. A fruit and vegetable distributor with operational requirements beyond a normal online store.
3. Potential future clients in both the United States and Latin America.

I want to turn this repeated demand into a reusable **white-label commerce foundation** that can later branch into client-specific implementations.

Use this document as an important business and scoping reference:

`/Users/milton/Downloads/ecommerce-project-playbook (1).pdf`

Read it before making architectural decisions. Preserve its distinction between reusable capabilities and project-specific work, especially this principle:

> Medusa is a strong fit when the commerce model is standard. A custom implementation may be better when the operational model itself is the product.

Do not treat every client as a Medusa project by default. We are evaluating Medusa as our likely foundation, not declaring it correct before testing it.

---

## Product vision

Build a reusable system for launching custom-branded e-commerce implementations with:

- A fully custom storefront.
- A reusable commerce backend.
- Client-specific branding and content.
- Replaceable payment, tax, invoicing, shipping, and notification providers.
- Support for US clients first, followed by Costa Rica and other Latin American markets.
- Isolated infrastructure and data for each client.
- A clean path for client-specific operational workflows.
- Repeatable discovery, proposal, estimation, launch, and support processes.

This is initially an **accelerator for client projects**, not a public multi-tenant SaaS or no-code store builder.

Each client should initially have:

- Their own deployment.
- Their own database.
- Their own domain.
- Their own storage.
- Their own payment-provider account and credentials.
- Their own analytics and monitoring configuration.

Do not design a multi-tenant control plane in the first version.

## Existing infrastructure reference

I already have another project named **Platru** that uses AWS. Treat Platru as the preferred reference for infrastructure conventions where they are relevant.

Before proposing new cloud architecture:

1. Inspect Platru if it is available in the workspace.
2. Identify its AWS services, container strategy, CI/CD, environment management, secret handling, logging, domains, certificates, and deployment workflow.
3. Reuse proven patterns when they fit this commerce project.
4. Document where commerce requirements justify a different choice.
5. Do not couple this new project to Platru's application code or domain model.

AWS is the default production target. The application must still remain containerized and portable, but we are not optimizing for arbitrary cloud providers before we have a real client requirement.

---

## Current stack hypothesis

Evaluate and, unless the technical spike disproves it, use:

- TypeScript throughout.
- Next.js App Router for the public storefront.
- Medusa v2 for the commerce backend and admin.
- PostgreSQL as the primary database.
- Do not introduce Redis in the initial spike unless the current Medusa version technically requires it for a capability we are proving.
- Evaluate Redis later for durable events, background jobs, workflow execution, distributed locking, sessions, or measured caching needs.
- Tailwind CSS for styling.
- A reusable internal component system, potentially beginning from shadcn/ui primitives without making the storefront look generic.
- Stripe as the first US payment provider.
- An adapter/provider architecture for ONVO or another Costa Rican gateway later.
- S3-compatible object storage for product media.
- Resend or Postmark for transactional email.
- Sentry for errors and observability.
- Playwright for full checkout and critical-flow testing.
- Vitest or the stack’s most appropriate native test tooling for unit and integration tests.
- pnpm workspaces and Turborepo only if they materially improve the repository; avoid monorepo complexity for its own sake.
- AWS as the default deployment target.
- Use the existing Platru project as a reference for proven AWS, Docker, CI/CD, secrets, environment, logging, domain, and observability conventions.
- Do not introduce Vercel or Medusa Cloud unless a concrete comparison shows they solve a requirement better than the established AWS approach.

Treat this as a hypothesis to validate against current official documentation. Do not rely on outdated Medusa v1 patterns, tutorials, packages, or APIs.

---

## Initial deployment direction

For the first spike, prefer:

```text
Local development
├── Next.js storefront
├── Medusa backend
└── PostgreSQL
```

Use Docker Compose where it improves reproducibility.

Do not add Redis merely because it is commonly shown in production diagrams. Redis can be used as a cache, but in a commerce system it may also support durable events, queues, background jobs, workflow state, sessions, or distributed locks. Those are production-hardening concerns that should be justified separately.

Before real production orders are accepted, create a Redis decision record covering:

- Which Medusa capabilities need it.
- Whether a separate worker process is required.
- Failure and retry behavior without it.
- Expected traffic and concurrency.
- Operational cost on AWS.
- Whether caching is needed based on measurement rather than assumption.

The likely AWS production direction is:

```text
Route 53
CloudFront
Application Load Balancer
ECS services for Next.js and Medusa
RDS PostgreSQL
S3-compatible media storage
Secrets Manager
CloudWatch and Sentry
```

ElastiCache Redis and a separate Medusa worker should be added only when justified by reliability, concurrency, background processing, or measured performance requirements.

## Required architectural boundaries

### Next.js owns

- Storefront presentation.
- Brand-specific design.
- Homepage and content pages.
- Product-list and product-detail rendering.
- Search and filter UX.
- Cart and checkout UX.
- SEO, metadata, structured data, and localization.
- Client-specific frontend behavior.

### Medusa owns

- Products, variants, categories, and collections.
- Pricing, currencies, and market/region rules.
- Inventory.
- Customers.
- Carts and authoritative totals.
- Promotions.
- Payments and payment state.
- Orders, refunds, fulfillment, and order state.
- Admin operations.
- Commerce workflows and business rules.

Do not recreate product, pricing, order, inventory, or payment truth inside Next.js.

Next.js may use server-side helpers or route handlers when useful, but Medusa must remain the commerce system of record.

---

## Architecture model

Separate the system into four kinds of capability.

### 1. Shared commerce core

Examples:

- Catalog.
- Variants.
- Inventory.
- Pricing.
- Cart.
- Checkout.
- Orders.
- Customers.
- Promotions.
- Refunds.
- Fulfillment.
- Notifications.
- Analytics instrumentation.
- Payment-webhook reconciliation.

### 2. Market packs

A market pack contains country- or market-specific behavior such as:

- Currency.
- Locale.
- Address schema.
- Payment providers.
- Taxes.
- Electronic invoicing.
- Shipping conventions.
- Checkout fields.
- Required legal content.

Start conceptually with:

- `market-us`
- `market-cr`

Do not model “LATAM” as a single market. Country-specific payment and compliance behavior must remain replaceable.

### 3. Vertical extensions

Examples:

- Boutique or jewelry.
- Produce distribution.
- Wholesale.
- Made-to-order products.

Do not move a vertical feature into the shared core simply because the first client needs it.

### 4. Client-specific customizations

Examples:

- Theme and brand.
- Content.
- Unique order states.
- Operational workflows.
- Data imports.
- Special integrations.
- Client-specific admin views.

Prefer extensions, workflows, modules, and configuration over modifying Medusa core.

---

## Initial reference implementation

The first reference implementation should be a polished **boutique or jewelry-style store** because it exercises standard commerce while still testing meaningful complexity:

- Categories and collections.
- Product variants.
- Rich product imagery.
- Search and filters.
- Inventory.
- Customer accounts.
- Guest checkout.
- Stripe payments.
- Orders and fulfillment.
- Refunds.
- Made-to-order lead times.
- High-value order review or fraud states.
- English and Spanish readiness.
- Store-specific branding.

Use realistic sample products and prices. Avoid meaningless placeholder content.

The produce-distributor use case should be evaluated after the standard store foundation works. It may require:

- Units such as kilogram, box, bunch, or unit.
- Frequent price changes.
- Variable final weight.
- Order windows or deadlines.
- Delivery zones and route planning.
- Packing and shopping lists.
- Partial authorization and capture.
- Store credit or wholesale pricing.

Do not force these into the first shared core. First determine which requirements Medusa can support cleanly and which would indicate that the operational model deserves a custom backend or a separate service.

---

## First assignment: research and technical spike

Do not begin by building the full platform.

First, inspect the current repository. If it is empty, initialize only what is necessary for the spike.

Then use **current official documentation and primary sources** to evaluate the current stable Medusa version and its recommended architecture.

Create a technical spike proving the following:

1. A Next.js storefront can fetch and render products from Medusa.
2. A product can have meaningful options and variants.
3. A customer can add a variant to a cart.
4. The cart total is calculated authoritatively by Medusa.
5. Checkout can be initialized with Stripe test mode.
6. Payment state is confirmed by a server-side webhook, not only by a browser redirect.
7. Webhook handling is idempotent.
8. An order can be viewed and managed in Medusa Admin.
9. One custom product field or model extension can be added without patching framework core.
10. One custom admin page or widget can be added.
11. One custom workflow or order-state extension can be demonstrated.
12. The system can run locally using PostgreSQL without Redis unless Redis is demonstrably required for the capability under test.
13. The storefront and backend can be deployed independently.
14. The repository can support a second branded storefront without copying the commerce backend wholesale.

Use Stripe test credentials only. Never request or commit live secrets.

---

## Medusa decision gate

At the end of the spike, write an Architecture Decision Record answering:

1. Does Medusa cover at least 80% of a standard custom-store implementation without fighting its abstractions?
2. Are custom product attributes and workflows upgrade-safe?
3. Can payment providers be replaced by market?
4. Can we build a Costa Rican provider integration without putting gateway logic into the storefront?
5. Can Medusa Admin be extended sufficiently for common client needs?
6. Can each client be deployed and maintained independently?
7. What Medusa assumptions break for produce distribution?
8. What would be easier with Shopify headless?
9. What would require a fully custom backend?
10. Is Medusa still the recommended default foundation?

Do not present Medusa as selected permanently until this gate is complete.

---

## Expected repository direction

Use this only as a starting direction, not a mandatory structure if current Medusa conventions suggest something better:

```text
white-label-commerce/
├── apps/
│   ├── storefront/
│   └── commerce/
├── packages/
│   ├── commerce-ui/
│   ├── design-tokens/
│   ├── storefront-config/
│   ├── market-core/
│   ├── market-us/
│   ├── market-cr/
│   ├── analytics/
│   ├── notifications/
│   └── testing/
├── verticals/
│   ├── boutique/
│   ├── jewelry/
│   └── produce/
├── docs/
│   ├── architecture/
│   ├── research/
│   ├── client-discovery/
│   ├── operations/
│   └── adr/
└── sales/
    ├── discovery-questionnaire.md
    ├── proposal-template.md
    ├── out-of-scope-template.md
    ├── estimation-template.md
    └── pre-kickoff-checklist.md
```

Keep the initial implementation smaller than this structure if many packages would be empty abstractions.

---

## White-label configuration goal

Eventually, a storefront should be configurable through typed configuration similar to:

```ts
export default defineStorefront({
  brand: {
    name: "Example Store",
    logo: "/brand/logo.svg",
    fonts: {
      heading: "Example Heading Font",
      body: "Example Body Font",
    },
  },

  market: "us",

  locales: ["en", "es"],

  features: {
    customerAccounts: true,
    guestCheckout: true,
    wishlists: false,
    reviews: false,
    localPickup: false,
  },

  payments: ["stripe"],
})
```

Do not build a no-code theme editor. Typed configuration plus reusable components is enough for the initial accelerator.

---

## Payment rules

These are non-negotiable:

- The merchant account belongs to the client.
- The client’s payment credentials must remain isolated.
- The backend creates and tracks payment sessions or intents.
- The payment webhook is the source of truth for final payment state.
- Webhook signatures must be verified.
- Webhook processing must be idempotent.
- Gateway transaction IDs must be stored with the order or payment record.
- Duplicate and out-of-order events must not corrupt order state.
- Secret keys must never reach the browser or repository.
- Build with test keys from the beginning.
- Refund and partial-refund behavior must be tested.
- Authorize-then-capture must be evaluated for variable-total businesses such as produce distribution.

---

## Engineering standards

- Use strict TypeScript.
- Avoid `any` unless unavoidable and documented.
- Prefer official framework extension points over patches.
- Do not modify installed package code.
- Do not create premature abstractions.
- Keep business logic out of React components.
- Validate environment variables at startup.
- Include `.env.example` files with no real secrets.
- Add structured logging around checkout, payment, webhooks, and order transitions.
- Add tests for all payment-state transitions.
- Add Playwright coverage for the complete happy-path purchase.
- Add at least one failed-payment test.
- Add at least one duplicate-webhook test.
- Add at least one interrupted-browser-after-payment test.
- Document local setup and deployment.
- Record major architectural decisions in ADRs.
- Keep the project runnable after every committed phase.
- Do not silently add features outside the agreed phase.

---

## Analytics principles

Instrument more than the first dashboard displays.

Capture from the beginning:

- Product viewed.
- Variant selected.
- Add to cart.
- Remove from cart.
- Checkout started.
- Checkout step reached.
- Payment succeeded or failed.
- Order created.
- Order status changed.
- Search query.
- Search with no results.
- Cart abandonment point.
- Out-of-stock attempt.
- Customer type, where lawful and appropriate.
- Revenue and order value.

Do not promise margin analytics unless cost-of-goods data is actually available and maintainable.

---

## Business artifacts to preserve

Use the attached playbook to turn the technical project into a repeatable client-delivery system.

Create or refine templates for:

- Discovery questionnaire.
- Today-versus-after proposal narrative.
- Module and hour estimate.
- Explicit out-of-scope list.
- Change-order procedure.
- Milestone payment plan.
- Monthly support retainer.
- Client responsibilities.
- Pre-kickoff checklist.
- Launch checklist.
- Post-launch analytics review.

Do not fabricate country-specific tax, invoicing, payment, or legal conclusions. Mark them as research tasks and verify them per market.

---

## Scope for the first implementation phase

The first implementation phase is complete when we have:

- A working Medusa backend.
- A working custom Next.js storefront.
- PostgreSQL configured.
- No Redis dependency in Phase 1 unless the spike proves it is required.
- A realistic boutique catalog.
- Product list and detail pages.
- Variants.
- Cart.
- Stripe test checkout.
- Verified and idempotent webhook processing.
- Order confirmation.
- Basic customer and order administration.
- One custom Medusa extension.
- One custom admin extension.
- Basic transactional email in development or a documented adapter.
- Basic analytics instrumentation.
- Unit/integration tests for payment logic.
- Playwright coverage for the purchase flow.
- Local-development documentation.
- An AWS deployment architecture proposal based on the Platru reference project.
- The Medusa decision ADR.
- A prioritized Phase 2 backlog.

Do not implement the Costa Rica pack, ONVO, electronic invoicing, route planning, a generic CMS, multiple themes, multi-tenancy, Redis caching, or an unnecessary distributed-worker topology in Phase 1 unless needed to prove a specific architectural boundary.

---

## Working process

Before changing code:

1. Read the reference PDF.
2. Inspect the repository.
3. Read current official documentation.
4. Summarize what exists and what is missing.
5. Propose a short phased plan.
6. Identify assumptions and risks.
7. Wait for approval only when a decision would materially lock the architecture or add significant scope.

During implementation:

- Work in small, verifiable phases.
- Run type checking, linting, tests, and builds after each meaningful phase.
- Report exact commands and results.
- Keep a running decisions log.
- Separate proven facts from assumptions.
- Flag framework limitations instead of hiding them.
- Prefer a working vertical slice over broad scaffolding.

At the end of each phase, report:

- What was built.
- What was verified.
- What remains unproven.
- Files changed.
- Tests run and their exact results.
- Architectural decisions made.
- Risks or follow-up questions.
- Recommended next phase.

---

## Start now

Begin with the research and technical-spike phase.

Your first response should contain:

1. Your understanding of the product and its boundaries.
2. A summary of the reference playbook’s most relevant architectural and commercial principles.
3. The current Medusa architecture you intend to validate.
4. A proposed minimal repository structure for the spike.
5. A step-by-step implementation plan.
6. The decision gates that could cause us to reject Medusa.
7. How the Platru AWS architecture can be reused without coupling the projects.
8. Whether Redis is actually required in the spike, with evidence.
9. Any critical questions that truly block the spike.

Do not write large amounts of production code until the plan and framework assumptions have been examined.
