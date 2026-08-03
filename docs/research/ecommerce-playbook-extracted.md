E-Commerce Project Playbook — Handoff
Prepared by: Guillermo Alfaro Purpose: Reusable methodology for scoping, pricing, and
selling custom e-commerce builds. Derived from a live Costa Rica project (produce
distributor) and adapted here for a US jewelry store. Status: Working template. Update as
we learn.
Part 1 — What actually transfers between projects
Most of what we built is reusable. Some of it is not. Know the difference before reusing
anything.
Transfers as-is Needs rework per project
Proposal structure and narrative approachPayment provider research (country-
specific)
Module breakdown and hour estimates Fee math and checkout design
implications
Scope-control language (out-of-scope list,
change orders) Tax and invoicing compliance
Pricing model (build fee + monthly retainer)Catalog model (units, variants,
inventory)
Buy-vs-build honesty framework Fraud and chargeback posture
Claude Design prompt structure Brand direction
Client-owns-the-payment-account principleLegal entity and contract terms
The single most important transferable asset is the proposal narrative — the “here’s
your business today vs. here’s your business after” framing. Non-technical owners don’t
buy modules. They buy a picture of their day being different.
Part 2 — The sales methodology

2.1 Structure of a winning proposal
Order matters. Sections 1–3 sell; sections 4–9 protect.
1. What we’re replacing — a two-column table: Today vs. With the app. One row per real
pain point, written in their vocabulary, not ours.
2. What gets achieved — outcomes in bold statements, each 1–2 sentences. Time saved,
money captured earlier, errors eliminated.
3. What the business looks like in a few months — narrative walkthrough of a normal
day. Morning, during the day, weekly, month-end. This is the section that closes deals.
4. Modules table — plain-language descriptions, hours visible, price only on the total row.
5. Investment — full value, discount shown explicitly, agreed price.
6. Monthly retainer
7. What we need from the client — with the note that delays move the timeline.
8. What’s not included — the longest list you can honestly write.
9. Terms — revisions, change orders, ownership, warranty.
2.2 Rules that keep the project profitable
Never itemize price per module. Show hours per module, price on the total row only.
Line-item pricing invites line-item negotiation.
Always show the discount explicitly. “Value $2,700 — discount $900 — agreed
$1,800.” The client understands what they received, and your rate stays anchored where
it belongs for the next client.
The out-of-scope list is the most valuable page in the document. Write it before you
write the modules. Everything the client mentioned casually goes on it.
Cap revisions per module (2 rounds is reasonable) and say what happens after.
Sell a retainer, not just a build. One-time revenue ends. Hosting, monitoring, backups,
and minor changes are work you’ll do anyway — charge for it.
Phase the scope. A $2,000 MVP that ships beats a $5,000 proposal that never gets
signed. Phase 2 funds itself from Phase 1 results.
2.3 Pricing model
Component Purpose

Build fee, split into 4 milestone paymentsCash flow during the build
Monthly retainer (hosting, monitoring, ≤3h
changes) Recurring revenue, ongoing relationship
Phase 2, quoted separately Expansion path, quoted after real usage
data
Milestones: signing → catalog + cart working → payments + admin working → production
launch.
2.4 The buy-vs-build conversation
Raise it yourself, before the client does.
Turnkey platforms are almost always cheaper on pure cost. Custom is justified by exactly
three things:
1. The catalog doesn’t fit a generic platform — unusual units of sale, complex variants,
made-to-order, variable pricing.
2. The operation, not the storefront — packing, routing, fulfillment workflow, margin
tracking. Platforms give a good store, not an organized business.
3. Local compliance the platform doesn’t handle — country-specific e-invoicing, tax
regimes.
If none of those apply, tell the client to use the platform. You lose one project and gain a
client who trusts you. You can also sell platform setup, branding, and the monthly retainer —
less money, far less work, door open for later.
Part 3 — Payment integration framework
This is the part that changes most between countries. The method for evaluating it does
not.
3.1 How to evaluate a gateway in any market
1. What are the locally dominant payment methods? Not what’s globally popular —
what people in that country actually use. Get this wrong and conversion suffers
regardless of how good the UI is.
2. Percentage vs. fixed fee, weighted against average order value. This is the

calculation that drives checkout design.
3. Aggregator or direct merchant account? Aggregators (Stripe, ONVO) hold funds and
settle to the merchant. Simpler onboarding, slightly higher rates.
4. Payout timing and payout fees. Some charge per payout — batching matters.
5. Does it support authorize-then-capture? Needed whenever the final amount may
differ from the ordered amount.
6. Refunds, partial refunds, dispute handling.
7. Tax treatment of the commission in that jurisdiction.
3.2 The AOV rule — the most portable insight we have
Fixed fees dominate low-ticket businesses. Percentage fees dominate high-ticket
businesses.
Scenario Order value Fee structure Effective rate
Produce (CR) ~$15 3.9% + $0.35 ~6.2%
Produce (CR) ~$48 3.9% + $0.35 ~4.6%
Jewelry (US) $1,200 2.9% + $0.30 ~2.93%
Design implications:
Low AOV → push the cheapest payment method visually, enforce a minimum order,
batch payouts.
High AOV → the fixed fee is noise. Optimize instead for fraud, disputes, and conversion
on expensive carts.
3.3 Architecture — identical for Stripe and ONVO
Both follow the same model. This flow is fully reusable:
Customer clicks "Buy"
  → backend creates order (status: pending) and requests a PaymentIntent
  → gateway returns an ID
  → frontend mounts the gateway's checkout with that ID
  → customer pays
  → gateway confirms with the issuing bank
  → gateway POSTs to your webhook
  → backend marks order paid → notifies merchant

  → fulfillment
Non-negotiable rules:
The webhook is the source of truth, not the browser callback. If the customer closes
the tab after paying, the frontend never fires but the webhook does.
Webhooks must be idempotent — duplicates will arrive.
Store the paymentIntentId on the order row. That’s the only link between your
database and the gateway.
Secret keys live in server environment variables. Never in the repo, never in the client.
Verify webhook signatures.
Build against test keys from day one.
3.4 Account ownership — applies to every project, every country
The merchant account belongs to the client, always. Never open it under your own name
or entity.
Tax withholdings and reporting are tied to the account holder ’s tax ID. If it’s yours, the
revenue is legally yours.
AML regulations exist specifically to catch third parties receiving funds on someone
else’s behalf.
Chargebacks and disputes land on the account holder.
You need only three credentials: publishable key, secret key, webhook signing secret.
You do not need dashboard ownership. Put in writing that the account is the client’s and
they may rotate keys at any time.
Part 4 — Market notes
4.1 Costa Rica (reference — the completed research)
Dominant method: SINPE Móvil. ~76% of adults use it. It is the primary method, not an
add-on.
ONVO Pay — best fit for CR SMBs. No monthly fee, no setup fee. ~1.5% SINPE Móvil,
3.9% + $0.35 card, ~$3 per payout. Card, SINPE, and SINPE Móvil in one platform.
Modern REST API, sandbox, JS SDK, embedded checkout, supports partial capture on

card.
Tilopay — comparable, higher rates (4.25% + $0.35 card, 2% + $0.35 SINPE).
BAC Credomatic — cheaper card rate (~2.5% + $0.12) but bank affiliation, setup fee,
heavier integration. Only worth it at volume.
Stripe does not support merchants in Costa Rica.
Turnkey competitor: CatalogoCR, from ~₡12,500/month with SINPE, ONVO, and
Tilopay built in.
Hidden costs: 13% VAT on the commission, 1.77% income tax withholding on card sales
(creditable, but affects cash flow), per-payout fee.
E-invoicing (v4.4) is mandatory, requires digital signature keys, CABYS product codes,
and CIIU codes for both parties. Use a certified provider’s API. Treat as a separate phase
— it’s a compliance project, not a feature.
4.2 United States (jewelry project)
Stripe standard rates, 2026:
Item Rate
Online card, domestic<cite index="79-1">2.9% + $0.30</cite>
In-person (Terminal) <cite index="79-1">2.7% + $0.05</cite>
Manually keyed <cite index="79-1">3.4% + $0.30</cite>
International cards <cite index="80-1">+1.5%</cite>
Currency conversion <cite index="80-1">+1%</cite>
ACH Direct Debit <cite index="79-1">0.8%, capped at $5</cite>
Dispute (chargeback)<cite index="79-1">$15</cite>
Stripe Tax <cite index="79-1">0.5%</cite>
Radar for Fraud Teams<cite index="79-1">$0.02–0.07 per transaction</cite>
<cite index="80-1">No setup or monthly fees on the standard plan.</cite>
What matters for jewelry specifically:

The $0.30 is irrelevant. At a $1,200 average order, effective rate is ~2.93%. Don’t
design around it.
Fraud and chargebacks are the real cost center. Jewelry is a top card-not-present
fraud category. A single fraudulent $2,000 order costs the merchant the ring, the
shipping, and a <cite index="79-1">$15 dispute fee</cite>. Budget for Stripe Radar
configuration as a real line item, not an afterthought.
ACH is worth offering on high-value orders. <cite index="79-1">At 0.8% capped at
$5</cite>, a $3,000 custom ring costs $5 via ACH versus ~$87 via card. Worth
surfacing for custom/bespoke orders where the customer is already waiting on
production time.
International cards add up fast. If the store ships abroad, the effective rate climbs
toward 5.4%. Model this before the client sets pricing.
Sales tax nexus is a real scope question. Stripe Tax at 0.5% handles calculation, but
registration and filing are the client’s responsibility. Put this in the out-of-scope list
explicitly.
Part 5 — Jewelry vs. produce: what changes in the build
The two projects look similar on a slide and are structurally different. Don’t reuse the
module table blindly.
Dimension Produce (CR) Jewelry (US)
Average order~$40 $500–5,000+
Catalog size Small, changes weekly Small, changes rarely
Price volatilityHigh — updated 1–2x/weekStable
Variants Unit of sale only (kg, bunch,
unit) Size, metal, stone, engraving
Inventory Simple stock counts Often one-of-a-kind or made-to-
order
Photography Functional Make-or-break
Purchase
decision Seconds, habitual Weeks, considered, high emotion

Returns Rare Frequent — sizing
Fraud risk Negligible High
Fulfillment Route planning by zone Insured, signature-required shipping
What this means for scoping the jewelry build:
Add hours for:
Variant modeling — ring size × metal × stone is a real combinatorial problem. Medusa
handles this natively, which is a point in its favor.
Product presentation — multiple high-res images, zoom, 360° or video, lifestyle shots.
On a $2,000 ring the imagery is the sales pitch. This is likely the highest-value module in
the whole project.
Fraud configuration — Radar rules, AVS/CVC enforcement, review queue for high-value
orders, manual review workflow.
Sizing guidance — ring sizer tool or guide. Directly reduces the return rate, which is the
merchant’s biggest hidden cost.
Made-to-order lead times — if applicable, order status needs production stages, not
just shipping stages.
Remove or reduce:
Frequent bulk price editing (prices are stable)
Delivery zone logic (shipping carriers instead)
High-frequency inventory turnover
Add to out-of-scope explicitly:
Sales tax registration and filing
Product photography
Appraisals, certifications, warranty documentation
Insurance and shipping carrier accounts
Custom/bespoke order quoting workflows
Part 6 — Medusa

For the jewelry project, Medusa is a good fit. Standard catalog, rich variant support,
order management, and a Stripe plugin — that’s most of the build, and it’s exactly what
Medusa is for.
Note for future projects: Medusa was not recommended for the produce project. When
the majority of the work is operational logic outside the standard commerce model (order
windows, partial capture, market shopping lists, store credit), you spend more time fighting
the framework’s abstractions than you save. The rule: Medusa wins when the commerce
model is standard; a custom stack wins when the operational model is the product.
Things to verify early on the jewelry build:
Variant option limits and how ring size × metal × stone models cleanly
Stripe plugin maturity and whether webhook handling meets the idempotency
requirements above
Admin extensibility for anything custom the client needs
Hosting and deployment story for both the backend and storefront
Part 7 — Module template
Baseline: ~108 hours for a standard MVP. Adjust per project.
# Module Baseline
hours Jewelry adjustment
1 Setup, infrastructure, environments,
deployment 6 —
2 Design system from brand identity,
mobile-first 10 +4 (high-end brand
expectations)
3 Catalog — categories, search, filters,
availability 12 +6 (variant complexity)
4 Cart and checkout 12 —
5 Payments, webhooks, order
confirmation 12 +4 (fraud rules, ACH option)
6 Landing / informational page 4 +4 (brand storytelling
matters more)

7 Order inbox and fulfillment states10 +4 (production stages,
review queue)
8 Product administration 10 —
9 Analytics dashboard 12 —
10Automated notifications 6 —
11QA and testing 8 +4 (variant matrix testing)
12Launch and training 6 —
Total 108 ~138
Add 15% contingency if the client is unfamiliar with software projects.
Part 8 — Analytics: instrument now, visualize later
Ship a modest dashboard. Capture far more data than you display.
Show in v1:
Sales by day / week / month
Order count and average order value
Top products by units and by revenue
Sales by region or channel
New vs. returning customers
Out-of-stock events and lost demand
Capture from day one even without a UI:
Timestamp on every order status change
Product views and add-to-cart events (shows what people look at but don’t buy)
Search queries with no results
Cart abandonment point
Cost of goods, if the client will record it
Be honest with the client about the last one. Without cost data, margin analytics are

fiction. Make recording it trivial or don’t promise the feature.
Revisit the dashboard 2–3 months post-launch with real data. Bill it under the retainer. This
is a strong retention mechanism — it creates a scheduled reason to be back in front of the
client.
Part 9 — Claude Design prompt template
Used to produce a designed proposal with embedded UI mockups in a single document.
Effective for closing non-technical clients.
Prompt sections:
1. Context — the client, their business, their current operation, the relationship, tone,
language, currency
2. Deliverable — one continuous document combining the written proposal and the UI
demo, screens interleaved into the narrative where they support the text
3. Visual direction — brand palette derived from the client’s logo; reference images with
explicit notes on what to take from each and what to ignore
4. Screen list — every screen described in interaction terms, not just layout
5. Real data — actual product names, prices, units. Never placeholder data; it destroys
credibility
6. Rules — the critical ones below
7. Proposal content — pasted in full
Rules that must appear in every prompt:
Do not invent features. Anything drawn will be assumed to be included in the price.
Explicitly list what must not appear.
No technical jargon anywhere in the client-facing document.
Do not change hours or prices.
Comparison table and module table must be visually prominent.
Investment and payment terms must be impossible to miss.
Keep the account-ownership disclosure intact.
Design a screen showing state changes, not just static layouts. The most valuable

mockup in the produce project was the catalog shown with some products already added
and others not — it made the core interaction obvious at a glance.
Part 10 — Pre-kickoff checklist
Before writing any code:
Merchant payment account opened in the client’s name, verified, bank account
configured
API credentials received (publishable, secret, webhook secret) — test keys first
Signed proposal with the out-of-scope list included
Complete product data: names, variants, units, prices, images
Brand assets in vector format
Shipping / delivery rules and costs confirmed
Domain secured or authorization to purchase
Named decision-maker with a committed review turnaround
Tax and compliance responsibilities explicitly assigned
First milestone payment received
Open questions for the jewelry project
1. Made-to-order, in-stock, or both? Changes order states and inventory model
significantly.
2. Does the client already have product photography? If not, this is the biggest risk to the
project’s success and it isn’t ours to solve.
3. Domestic US only, or international shipping? Drives the fee model and the tax scope.
4. Expected average order value? Determines whether ACH is worth building.
5. Existing sales channel to migrate from, or a launch from zero? Changes the “today vs.
after” narrative entirely — and with it, the whole proposal.
6. Who handles sales tax registration and filing? Get this answered in writing before
signing.

