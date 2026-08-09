---
status: accepted
date: 2026-08
---

# ADR 0002 — Historical price integrity, applied tier and audit (Pablo)

Status: **shipped** (P2A, 2026-08-04, Medusa 2.18.0). Evidence: live
verification through the API plus 9 integration tests
(`pablo-price-integrity.spec.ts`, 9/9 green against a real throwaway database).

## 1. Historical price snapshot — NATIVE, verified

Medusa freezes the price at order time. Flow proven live and in tests: order at
₡1,300 → price list updated to ₡1,350 → the old order re-read still holds
₡1,300 and a ₡2,600 total; the new order uses ₡1,350.

Persisted fields (verified in Postgres, not in the Admin):

| Data | Where it lives |
|---|---|
| Unit price | `order_line_item.unit_price` (numeric) + `raw_unit_price` (jsonb BigNumber, precision 20) |
| Quantity | `order_item.quantity` + `raw_quantity` (BigNumber) |
| Product identity | `order_line_item.product_id/product_title/variant_id/variant_sku/variant_title/variant_option_values` — denormalized, i.e. a snapshot of the name and unit of sale |
| Line subtotal/total | Computed from unit_price × quantity plus adjustment rows (`order_line_item_adjustment`) and tax rows (`order_line_item_tax_line`) — the ROWS are the snapshot |
| Discounts / taxes | Per-line adjustment and tax-line tables (empty in Pablo's slice: no promos, CR tax region had no rates yet) |
| Currency | `order.currency_code` |

No floats: BigNumber in the raw columns; test 10 proves 3 × 1234.1 = 3702.3
exactly.

## 2. Applied tier — order metadata, written server-side

No new entities: `order.metadata` via the `order.placed` subscriber
(`src/subscribers/order-placed.ts` → `src/utils/order-tier-snapshot.ts`):

```
applied_tier            HOUSEHOLD | REGULAR | SPECIAL
tier_customer_group_id  group that produced the price (null if HOUSEHOLD)
tier_price_list_id      the group's active price list (null if HOUSEHOLD)
is_guest_order          customer without a registered account
```

It represents the moment of the order: test 6 proves that moving a customer
from REGULAR to SPECIAL afterwards does NOT rewrite the historical tier. The
group is read from the `customer_group.metadata.price_tier` value (seeded),
never from the group's name.

A single subscriber handles both the tier and the high-value review flag,
deliberately: both do a read-modify-write of metadata, and as separate
subscribers they were a lost-update race.

Known and accepted window: the subscriber runs milliseconds after the order is
created; a group change inside that window would be recorded with the new
group. Irrelevant at Pablo's scale.

## 3. Price-change audit — minimal module plus capture at the edge

Medusa does NOT ship price history (verified: no audit table anywhere in the
schema; price list updates overwrite the `price` row).

- `price_history` module (`src/modules/price-history/`): append-only
  `price_change` table holding variant, SKU, tier, price list, currency,
  previous amount (null = created), new amount (null = deleted), who (admin
  user id), when, and source. Amounts in bigNumber.
- Middleware capture (`src/api/middlewares.ts`) on the admin price routes
  (price-list batch and product/variant updates): snapshot before → diff after
  the response → rows. **This covers edits made from the native Admin too** —
  closing the gap flagged in P1.
- Implementation findings: (a) the `variant→price_set.prices` relation returns
  ONLY base prices — price-list prices are read from the price-list side and
  mapped by `price_set_id`; (b) the deferred capture cannot use `req.scope`
  (the transaction is closed once the response finishes) → global container;
  (c) captures are serialized in a queue with a retry on "Transaction query
  already complete" (a clash with subscriber transactions) — without the queue,
  rows were lost under consecutive edits (test 9 covers this).
- Verified live: `TOMATE-KG REGULAR 1320→1300` and `HOUSEHOLD 1500→1550`, with
  actor and source `admin-api`.

Accepted limitation: changes made by direct calls to module services
(scripts/seed) do not go through HTTP and are not audited unless they record
with `source: "seed"|"exec"`. The current seed creates prices rather than
changing them.

## 4. One-price-group rule — corrected and enforced

Reproduction on 2.18 (live): a customer in REGULAR and SPECIAL simultaneously →
**the historical bug (medusa#11875/#13034: price lists ignored) does NOT
reproduce**; ₡1,150 applied (the cheapest won). The rule stands with a
corrected justification: with two groups, which price wins is internal engine
behaviour (it varies between versions), not a business contract, and the
snapshot's tier would be ambiguous.

Backend enforcement (`src/utils/tier-group-guard.ts` plus middleware) on both
admin routes (`customer-groups/:id/customers` and
`customers/:id/customer-groups`):

| Operation | Result |
|---|---|
| Add SPECIAL to a REGULAR customer | 400 with an actionable Spanish message |
| Add REGULAR to a SPECIAL customer | 400 (symmetric) |
| Remove the current group | allowed → customer returns to HOUSEHOLD |
| Tier change | allowed in two steps, or remove+add in the same call |

Known bypass: direct calls to module services skip the middleware. Accepted —
Pablo operates through the Admin.

## 5. Native Admin for editing prices — evaluated: INSUFFICIENT for the weekly flow

The real flow for the 3 prices of ONE product (e.g. Tomate/kg):

1. **HOUSEHOLD**: Products → search → Tomate → Edit prices → grid with EUR/USD/
   CRC columns (the store's three currencies) → edit the CRC cell → save
   (~5 steps).
2. **REGULAR**: Price Lists → pick "Precio cliente (REGULAR)" → Edit prices →
   locate Tomate → CRC column → save (~5–6 steps).
3. **SPECIAL**: repeat in the other price list (~5–6 steps).

≈16 steps across 3 surfaces per product; for Pablo's weekly update (dozens of
products) that is hundreds of steps. Real risks: editing the wrong currency
column (the grid shows EUR/USD/CRC), confusing the price lists (sibling
titles), and there is no view showing the 3 prices together and no history UI.
For occasional one-off edits the native Admin is reasonable, and the audit
already covers it.

**Recommendation: option 3** — a dedicated prices screen (an Admin UI Route:
product/presentation × 3 tiers table, CRC only, inline editing, showing each
cell's last change from `price_change`). It reuses the existing capture because
it writes through the same admin routes. **Not implemented in P2A** (the
brief's rule: first demonstrate insufficiency — demonstrated). It is the
natural candidate for P2B.

## Appendix P2B — the "Precios" screen (2026-08-04)

Section 5's recommendation was implemented as an Admin UI Route ("Precios"):
product × tier grid, CRC only, row-level editing, per-variant history. New
decisions:

- **Composed workflow with compensation — NOT strict database atomicity.**
  There is no single SQL transaction covering the three changes; what exists is
  an **observable all-or-nothing result through compensations** in the workflow
  engine. Full precision:

  | # | Step (execution order) | Its own compensation |
  |---|---|---|
  | 1 | `updateProductVariantsWorkflow` (base price) | restores the variant's previous prices |
  | 2 | `updatePriceListPricesWorkflow` (existing tier rows) | restores the previous amounts in the price lists |
  | 3 | `createPriceListPricesWorkflow` (missing tier rows) | deletes the created rows |

  Failure scenarios (P2C, verified where indicated):
  - **Step 1 fails** → nothing ran; error to the client; state intact.
  - **Step 2 fails** → step 1 compensates (base price restored). *Verified by a
    rollback test: injecting a non-existent price id into step 2, the base
    price returns to its original value and no history remains.*
  - **Step 3 fails** → steps 1–2 compensate.
  - **The history write fails** (this happens AFTER the workflow): prices DID
    change; the route does not return an error (that would invite a confusing
    retry of something that persisted) — it responds success with
    `audit_warning` and leaves an explicit `logger.error`. That operation's
    history is lost; the grid still shows the truth.
  - **A compensation fails**: the engine logs the compensation error and the
    system can be left **temporarily inconsistent** (e.g. base restored but
    price list not). With the in-memory workflow engine (no Redis) that
    evidence lives only in logs. Detection: the "Precios" grid shows the real
    state (all 3 prices together), and the absence of a `price_history` row
    signals that the current state did not come from an audited edit. Repair:
    save the trio again from the screen.
  - **Transient inconsistency window**: between steps (milliseconds) a
    concurrent read can see partial state — inherent to compensation without a
    single transaction; irrelevant at Pablo's scale and accepted.
- **Security by construction**: the browser sends only `{household, regular,
  special}` (zod `strict`); price/price-list/price-set ids and the currency are
  resolved on the server. There is no manipulable id.
- **Two audit paths, no overlap**: the screen writes `price_change` directly
  (exact diffs, `changed: 0` if identical); P2A's middleware still covers the
  native Admin. The screen's own route is NOT in the middleware's matchers.
- **Replace semantics on the variant update**: ALL base prices are re-sent with
  only the CRC one modified (proven: the USD base price survives).
- Measurement against the native Admin: 3 surfaces/~16 steps → 1 surface/~4
  steps, wrong-currency risk eliminated (only CRC exists on the screen). Detail
  in the log.
- Test gotcha that cost an iteration: `medusaIntegrationTestRunner` restores the
  DB snapshot before EVERY test — tests must be self-contained.

## Pablo's questions that touch this ADR

- Q4 (price negotiated per customer) — would swap groups→price lists for a 1:1
  per customer, or a custom module; the one-group rule generalizes to "a single
  source of price".
- Q5/Q6 (who assigns the tier, and whether it expires) — today: admin only, no
  expiry.
- Q7 (VAT included) — affects how amounts are displayed, not the snapshot.
- Q3 (are there always 3 prices?) — today a variant with no price in a price
  list falls back to the base price for that tier; confirm whether that is the
  desired behaviour.

> **Note (2026-08 reconciliation).** Tier pricing is still correct, but tier
> customers do **not** order through the storefront in the MVP — orders are
> entered by hand from the Admin, and the price-list machinery is what prices
> them. See [ADR-0010](0010-tier-customers-order-via-admin.md).
