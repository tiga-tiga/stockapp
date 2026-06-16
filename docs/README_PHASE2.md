# SAVANNA Inventory — Phase 2: Inventory Core

Read-only product table with multi-field search, faceted filters, server-side sort/pagination, and trigram-backed fuzzy name search. Editing is intentionally deferred to Phase 3.

---

## Setup

```bash
npm install
npm run db:generate    # generates SQL migration for the products table
npm run db:migrate     # applies it (also runs CREATE EXTENSION IF NOT EXISTS pg_trgm)
npm run seed:products  # inserts ~30 sample SKUs, idempotent
npm run dev            # visit /inventory
```

After login, `/inventory` is the default landing page. `/dashboard` is still reachable from the sidebar.

---

## Query patterns

The hot path is `listProducts()` in `lib/products/queries.ts`. It runs **six queries in parallel** via `Promise.all`:

1. The paginated `SELECT` (with `LIMIT`/`OFFSET` and `ORDER BY`)
2. The total `COUNT(*)`
3. Facet counts for `category`
4. Facet counts for `season`
5. Facet counts for `savanna_color`
6. Facet counts for `size`

Each facet query excludes its own dimension from the WHERE clause, so a "Category" dropdown still shows categories the user could click — this is standard faceted-search behavior.

### Search dispatch

- `q` is all digits → prefix `LIKE '<q>%'` across **gl_barcode, internal_barcode, savanna_barcode, vendor_code**. Hits the equality/B-tree indexes.
- `q` is text → `product_name % q` (trigram similarity, hits the GIN trgm index) **OR** `vendor_code ILIKE '<q>%'`. Results are ordered by `similarity(product_name, q) DESC` when no explicit sort is set, so close matches surface first.

### Sort safety

`sortBy` is whitelisted via `SORTABLE_COLUMNS` in `lib/products/constants.ts`. The URL parser rejects anything else, so unindexed sorts and SQL identifier injection are both impossible by construction. Every sort also appends `ORDER BY ..., id ASC` as a tiebreaker for stable pagination.

### Stock × Shop

The combination forms one of nine compound predicates:

| stockStatus  | shop=both                                  | shop=mainshop                   | shop=retailer                   |
| ------------ | ------------------------------------------ | ------------------------------- | ------------------------------- |
| any          | (no predicate)                             | (no predicate)                  | (no predicate)                  |
| in_stock     | main > 0 OR retailer > 0                   | main > 0                        | retailer > 0                    |
| low_stock    | main BETWEEN 1 AND 5 OR retailer BETWEEN…  | main BETWEEN 1 AND 5            | retailer BETWEEN 1 AND 5        |
| out_of_stock | main = 0 OR retailer = 0                   | main = 0                        | retailer = 0                    |

> Edge case: with `shop=both` + `stockStatus=out_of_stock`, the OR matches a row where *either* shop is empty (not both). If you ever need "out in both shops," add `stock_mainshop = 0 AND stock_retailer = 0` as a separate option.

### Performance notes

Indexes that the hot path relies on (see `lib/db/schema.ts`):

- `products_product_name_trgm_idx` (GIN with `gin_trgm_ops`) — fuzzy name search
- `products_gl_barcode_idx`, `products_internal_barcode_idx`, `products_vendor_code_idx` — prefix-LIKE works because the search uses `'q%'` (left-anchored), which Postgres can use a B-tree for
- `products_savanna_barcode_unique` — partial unique (only when not null)
- `products_category_idx`, `products_season_idx`, `products_savanna_color_idx`, `products_is_active_idx` — filter predicates and facet GROUP BY

To profile any of this on real data:

```sql
EXPLAIN ANALYZE
SELECT * FROM products
WHERE is_active = true AND product_name % 'kafta'
ORDER BY similarity(product_name, 'kafta') DESC, id ASC
LIMIT 50;
```

You should see `Bitmap Heap Scan on products` driven by the trigram GIN index.

---

## URL format

All inventory state lives in the URL. Examples:

```
/inventory
/inventory?q=kaftan
/inventory?q=629&category=Dress%2CCape
/inventory?category=Dress&color=Army%20Green%2CBlack&stock=low_stock&shop=mainshop
/inventory?sort=price:desc&page=3&pageSize=100
```

Param reference:

| Param      | Type                                      | Example                            |
| ---------- | ----------------------------------------- | ---------------------------------- |
| `q`        | string                                    | `?q=zaina`                         |
| `category` | comma-separated values                    | `?category=Dress,Cape`             |
| `season`   | comma-separated values                    | `?season=Ramadan%202025,Eid%202025`|
| `color`    | comma-separated savanna_color values      | `?color=Black,Army%20Green`        |
| `size`     | comma-separated sizes                     | `?size=S,M`                        |
| `stock`    | `any` \| `in_stock` \| `low_stock` \| `out_of_stock` | `?stock=low_stock`     |
| `shop`     | `both` \| `mainshop` \| `retailer`        | `?shop=mainshop`                   |
| `sort`     | `<column>:<asc\|desc>` (whitelisted columns) | `?sort=stockMainshop:desc`     |
| `page`     | integer ≥ 1 (default 1)                   | `?page=4`                          |
| `pageSize` | one of `25`, `50`, `100`, `200`           | `?pageSize=100`                    |

Defaults are omitted from the URL by `buildSearchParams` to keep links readable.

---

## How to add a new filter

Say you want to filter by `brand`:

1. **Schema** — `brand` already exists. If your new field needs an index, add it in `lib/db/schema.ts` and run `npm run db:generate && npm run db:migrate`.
2. **Constants** — if it's a sortable column, add the key to `SORTABLE_COLUMNS`. If it's a visible table column, add it to `ALL_COLUMNS` and provide a `COLUMN_META` entry in `inventory-table.tsx`.
3. **URL param** — extend `ProductListSearchParams` and parse the value in `parseProductSearchParams` (plus serialise in `buildSearchParams`).
4. **Query** — extend `ProductListParams` and add a `conds.push(...)` branch in `buildConditions`. If you want facet counts, add a fifth facet by extending the `facetQuery` switch and the `Promise.all` call in `listProducts`.
5. **UI** — drop a `<MultiFilter>` (or `<StockFilter>`-style dropdown) into `filter-bar.tsx`, wired to `current.<your-field>` / `update({ <your-field>: v })`.

End-to-end, a new multi-select filter is roughly one schema line, one URL-param line, one WHERE branch, one facet branch, one UI line.

---

## Files added in Phase 2

```
lib/products/
  constants.ts        ← sortable cols, page sizes, size order, column meta
  url-params.ts       ← parser + builder for ?q=...&category=...
  queries.ts          ← listProducts (search + filter + sort + facets + paging)

app/(dashboard)/inventory/
  page.tsx            ← Server Component — orchestrates the query
  loading.tsx         ← Skeleton state
  _components/
    action-buttons.tsx       ← Role-gated Export/Import/New (toast for now)
    column-visibility.tsx    ← Show/hide columns menu (localStorage)
    filter-bar.tsx           ← All filter chips
    highlight.tsx            ← <mark> the search term in cells
    inventory-table.tsx      ← The table itself, sticky header, badges
    multi-filter.tsx         ← Searchable multi-select popover with counts
    pagination.tsx           ← Numbered page controls + page-size select
    search-box.tsx           ← Debounced URL-synced search input
    sortable-header.tsx      ← Click-to-cycle ASC → DESC → off
    stock-badge.tsx          ← Red / amber / green pill
    stock-filter.tsx         ← Combined Stock + Shop dropdown
    use-search-params-updater.ts  ← Hook around router.push + URL builder

scripts/seed-products.ts     ← npm run seed:products (idempotent)
```

### Files modified from Phase 1

- `lib/db/schema.ts` — added `products` table + relations + types
- `scripts/migrate.ts` — `CREATE EXTENSION IF NOT EXISTS pg_trgm` before migrate
- `app/(dashboard)/sidebar.tsx` — Inventory link enabled, promoted to first item
- `app/page.tsx`, `app/(auth)/login/actions.ts`, `lib/auth.config.ts` — post-auth redirect changed from `/dashboard` to `/inventory`
- `package.json` — new deps: `@tanstack/react-table`, `cmdk`, radix `checkbox` / `dropdown-menu` / `popover`; new script: `seed:products`

---

## What's intentionally NOT here

- ❌ Any kind of edit, including the +New / Import / Export action buttons (Phase 3 + 5 — buttons render with a "coming soon" toast)
- ❌ Bulk select / row checkboxes (Phase 3)
- ❌ Per-product detail page (Phase 3)
- ❌ Audit-log writes for products (Phase 3 — Phase 2 is read-only)
- ❌ Timeline page (Phase 4)
- ❌ Excel import / export (Phase 5)
