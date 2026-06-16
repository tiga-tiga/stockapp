# Phase 7 — Sales, Website Stocks, Dashboard

Adds a third stock location (**Website**), an editable **SOLD** count, a full
**sales** system with void capability, a **/sales** history page, and a real
**dashboard** summary. Everything from Phases 1–6 keeps working unchanged.

## Migration

`drizzle/0003_phase7_sales.sql` (generated from `lib/db/schema.ts`):

- `ALTER TYPE audit_action_type ADD VALUE 'SALE_RECORDED' / 'SALE_VOIDED'`
- `products.stock_website integer NOT NULL DEFAULT 0` (additive, backfills 0)
- `import_snapshots.stock_website integer NOT NULL DEFAULT 0`
- new `sales` table with `total_amount` as a **stored generated column**
  (`quantity * unit_price`), CHECK constraints (`quantity > 0`,
  `unit_price >= 0`, `stock_source IN ('mainshop','website','retailer')`), and
  five indexes (incl. the partial `sales_sold_at_active_idx WHERE is_voided = false`
  for dashboard queries).

Apply with `npm run db:migrate` (runs against `POSTGRES_URL`). The enum
`ADD VALUE` statements are safe on Neon (PG 15+).

## Stock model

The single `Shop` filter (`both | mainshop | retailer`) became a **multi-select**
over `mainshop | website | retailer` (`lib/products/constants.ts → SHOP_KEYS`).

- URL param `?shop=` is now a comma list (`?shop=mainshop,website`). Backward
  compatible: the legacy single value and `?shop=both` both resolve to "all
  shops" (`lib/products/url-params.ts → parseShops`).
- A product is "in stock" when **any** selected shop has stock > 0;
  "out of stock" means 0 in **every** selected shop.
- `WEBSITE STOCKS` sits between `STOCKS IN HOUSE` and `STOCKS IN GL` everywhere
  (table, edit panel, create form, Excel). Same green/amber/red badge logic and
  the same inline-edit behavior (`product:edit_quantity`+).

`SOLD` is now inline-editable for **ADMIN / EDITOR_FULL** only
(`product:edit_sold`), audited as `QUANTITY_UPDATED` with `field_changed = 'sold'`.
For everyone else it stays read-only ("auto-updated by sales").

## Permissions (`lib/auth/permissions.ts`)

| Permission           | ADMIN | EDITOR_FULL | EDITOR_QUANTITY | VIEWER |
| -------------------- | :---: | :---------: | :-------------: | :----: |
| `product:edit_sold`  |   ✓   |      ✓      |                 |        |
| `sale:record`        |   ✓   |      ✓      |        ✓        |        |
| `sale:void`          |   ✓   |             |                 |        |
| `sale:read`          |   ✓   |      ✓      |        ✓        |   ✓    |

## Sales data model

`sales` snapshots the product (`product_name_snapshot`, `savanna_barcode_snapshot`,
`category/size/savanna_color`) at sale time, so historical rows stay readable
after the product is edited or soft-deleted. `product_id` keeps an FK (products
use soft delete, never hard delete). `total_amount` is computed in the DB.

### recordSale (`app/(dashboard)/sales/actions.ts`)

One transaction:

1. `assertCan('sale:record')`
2. `SELECT … FOR UPDATE` the product, verify it's active + version matches
3. validate `sold_at` (not future, not before product creation)
4. check the chosen `stock_<source>` has enough → else `INSUFFICIENT_STOCK`
5. decrement that stock column, increment `sold`, bump `version`
6. `INSERT` the sale with all snapshot fields
7. three audit rows under **one** `correlation_id`:
   - `QUANTITY_UPDATED` (stock decrement, `field_changed = stock_<source>`)
   - `QUANTITY_UPDATED` (`field_changed = sold`)
   - `SALE_RECORDED` (`entity_type = 'sale'`, full metadata)
8. returns `{ saleId, newVersion, newStockValue, newSoldValue }`

Typed errors: `UNAUTHENTICATED | FORBIDDEN | STALE_VERSION | INSUFFICIENT_STOCK |
VALIDATION_FAILED | NOT_FOUND`.

### voidSale (ADMIN only) — void semantics

`is_voided` flips to true; **the row is kept**. The transaction:

- guards against double-void (`is_voided = false` check — idempotent)
- looks up the product (may be soft-deleted — still reverses the numbers; never
  re-activates a deactivated product)
- adds `quantity` back to `stock_<source>`, subtracts `quantity` from `sold`,
  bumps `version`
- sets `voided_at / voided_by / void_reason`
- audits `SALE_VOIDED` + the two reverse `QUANTITY_UPDATED` rows under one
  `correlation_id`

Voided sales stay visible on `/sales` (strikethrough + red badge) behind the
"Show voided" toggle, and are **always excluded** from dashboard totals and the
`/sales` "Total" line.

## /sales page

`app/(dashboard)/sales/` — all logged-in roles (`sale:read`). Server-side
search (product / barcode / customer / staff), multi-select stock-source +
staff filters, date-range presets (Today / Yesterday / Last 7 / Last 30 / This
month / Last month / Custom), "Show voided" toggle, sortable `sold_at` (default
DESC) / `total_amount` / `quantity` with an `id` tiebreaker, and pagination
(page size capped at 200). The header "Total" is the sum of **non-voided** sales
matching the current filters. CSV export (`/sales/export`, ADMIN / EDITOR_FULL)
respects every filter and writes an `EXPORT` audit row.

## Dashboard (`/dashboard`)

`lib/sales/queries.ts → getDashboardSummary` runs five queries in parallel (all
exclude voided sales):

- This Week (ISO Mon–Sun), This Month (calendar), All Time — count + revenue
- Recent Sales (latest 10)
- Top Products This Month (grouped by `product_id`, units DESC then revenue DESC, top 10)

> Timezone: week/month boundaries use the **server clock** (documented
> limitation — refine to per-viewer tz later).

ADMIN / EDITOR_FULL also see a **Low stock** banner (`getLowStockSummary`):
products with 0 stock across all shops, and products with 1–5 in any shop,
linking to `/inventory?stock=low_stock`. Skeleton loading state + a friendly
empty state when no sales exist yet.

## Excel import/export

`WEBSITE STOCKS` is now a canonical column between `STOCKS IN HOUSE` and
`STOCKS IN GL` (`lib/excel/schema.ts`), with header aliases
(`website stocks`, `stock website`, `web stocks`, `website`, `web`, …). Export
writes 17 columns; round-trip (export → re-import) reports 0 changes.

**Missing-column tolerance:** `WEBSITE STOCKS` is optional. A file without it is
accepted; the preview lists it under "Missing optional columns". New products
default `stock_website` to 0; existing products keep their current value when
"preserve existing stock" is on (same per-cell-null semantic as the other stock
columns). The merged-cell `GL BARCODE 2` logic and the
`ON CONFLICT (savanna_barcode) WHERE savanna_barcode IS NOT NULL` upsert are
untouched. Rollback restores `stock_website` like any other column.

## Timeline

A sale's three audit rows share one `correlation_id` but carry mixed action
types with identical in-transaction timestamps, so `primaryAction` is ambiguous.
`audit-group-item.tsx` detects the `SALE_RECORDED` / `SALE_VOIDED` row in the
group and renders it as the headline (green / amber), e.g.
*"Recorded a sale — Black Dress ×1 · AED 4,200 · from In House · for Ms. Khalifa"*.
The stock/sold deltas remain available under "details".

## What's intentionally not built

Customer CRM, tax/discounts, multi-currency, refunds, inter-shop transfers,
quotas/commission, charts, receipt printing, hard-deletes — all out of scope
(see the Phase 7 brief).
