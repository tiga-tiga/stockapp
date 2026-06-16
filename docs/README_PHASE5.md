# SAVANNA Inventory — Phase 5: Excel Import, Export & Rollback

Phase 5 closes the loop on inventory data: round-trip xlsx in and out of the same canonical schema, with a 3-stage import flow (upload → preview → confirm), automatic pre-import snapshots, and a rollback that preserves manual edits made after the import.

---

## Setup

```bash
npm install                 # adds exceljs
npm run db:generate         # generates the additive migration for imports / import_snapshots
npm run db:migrate          # creates the tables + the "one PENDING at a time" partial unique index
npm run dev
```

No new env vars. The xlsx upload limit is configured in `next.config.ts` (`serverActions.bodySizeLimit: "10mb"`) and the executeImport timeout is set on the preview page (`export const maxDuration = 60`).

---

## Role matrix

| Action                | VIEWER | EDITOR_QUANTITY | EDITOR_FULL | ADMIN |
| --------------------- | :----: | :-------------: | :---------: | :---: |
| Export current view   |   ✅    |        ✅        |      ✅      |   ✅   |
| Export everything (incl. deactivated) | ❌ | ❌ | ✅ | ✅ |
| Import                |   ❌    |        ❌        |      ✅      |   ✅   |
| Rollback an import    |   ❌    |        ❌        |      ❌      |   ✅   |
| View import history   |   ❌    |        ❌        |      ✅      |   ✅   |

Implemented as four new permissions in `lib/auth/permissions.ts`: `inventory:export`, `inventory:import`, `inventory:rollback`, `inventory:import_history`. Every server action calls `assertCan()` before doing anything.

> **Rollback stays ADMIN-only.** EDITOR_FULL can run imports, but the destructive rollback path is intentionally gated to the highest privilege. On the history page, EDITOR_FULL sees rollback-eligible rows with a *disabled* Rollback button + "Admin only" tooltip — they can see what's recoverable without being able to trigger it.

---

## Canonical Excel schema

Sheet name **`Inventory`**. Header row first. Both import and export emit/expect these exact headers (case- and whitespace-insensitive on import, exact on export).

| Header              | DB column           | Type            | Required |
| ------------------- | ------------------- | --------------- | :------: |
| BRAND               | `brand`             | text            |          |
| CATEGORY            | `category`          | text            |    ✅     |
| SEASON              | `season`            | text            |          |
| PRODUCT NAME        | `product_name`      | text            |    ✅     |
| GL COLOR            | `gl_color`          | text            |          |
| SAVANNA COLOR       | `savanna_color`     | text            |          |
| PRICE               | `price`             | numeric (AED)   |          |
| SIZE                | `size`              | text            |    ✅     |
| VENDOR CODE         | `vendor_code`       | text            |          |
| GL BARCODE          | `gl_barcode`        | text            |          |
| INTERNAL BARCODE    | `internal_barcode`  | text            |          |
| **SAVANNA BARCODE** | `savanna_barcode`   | text (13 digit) | ✅ — **matching key** |
| STOCKS MAINSHOP     | `stock_mainshop`    | integer ≥ 0     | (default 0) |
| STOCKS RETAILER     | `stock_retailer`    | integer ≥ 0     | (default 0) |
| SOLD                | `sold`              | integer ≥ 0     | (default 0) |
| NOTES               | `notes`             | text            |          |

The matching key for "is this an existing product or a new one" is **SAVANNA BARCODE**. Every row in the file must have one — missing rows are rejected as errors. Duplicates within the file mark all occurrences as errors so the admin has to dedupe at source.

Barcodes are written as TEXT format on export (preserves leading zeros and 13-digit precision). PRICE is formatted `AED #,##0.00`.

---

## Import flow

### Stage 1 — Upload (`/inventory/import`)
- ADMIN drops a `.xlsx` on the drop zone. Max 10 MB.
- Server action `uploadImportFile` parses + validates + classifies in memory, then stores: the raw file bytes (`source_file bytea`), the parsed valid rows + counts + error list (`preview_summary jsonb`), and inserts an `imports` row with `status = 'PENDING'`.
- A partial unique index `ON imports ((1)) WHERE status = 'PENDING'` is the source of truth for "at most one pending import in the whole system." If a second admin tries to upload while one is pending, Postgres raises 23505 and we redirect with `?error=PENDING_EXISTS`.

### Stage 2 — Preview (`/inventory/import/[id]/preview`)
Pure server-rendered summary read from `imports.preview_summary` — no re-parse. Shows:
- Row counts: rows in file / will update / will create / will deactivate / errors / unchanged
- Errors table (first 50 visible, full set downloadable as CSV)
- New-products table
- Deactivations table
- Sticky Confirm bar

### Stage 3 — Execute (`executeImport` server action)
Single transaction:

```
BEGIN
  SELECT * FROM imports WHERE id = $id FOR UPDATE
  -- guard: status must still be PENDING (idempotent against double-click)

  -- Snapshot phase
  INSERT INTO import_snapshots (...)
    SELECT ..., $importId FROM products

  -- Upsert phase (chunked 500/row)
  INSERT INTO products (...) VALUES (...), (...), ...
    ON CONFLICT (savanna_barcode) DO UPDATE
    SET ..., is_active = TRUE, deactivated_at = NULL,
        version = products.version + 1, updated_at = NOW(), updated_by = $actor

  -- Deactivate phase
  UPDATE products
    SET is_active = FALSE, deactivated_at = NOW(), deactivated_by = $actor,
        version = version + 1, updated_at = NOW(), updated_by = $actor
    WHERE id = ANY($deactivateIds) AND is_active = TRUE

  -- Mark import COMPLETED + write stats
  UPDATE imports SET status='COMPLETED', completed_at=NOW(), ... WHERE id = $id

  -- Single IMPORT audit row
  INSERT INTO audit_log (action_type='IMPORT', metadata=...)

  -- Prune snapshots beyond the 5 most recent COMPLETED imports
  DELETE FROM import_snapshots WHERE import_id NOT IN (
    SELECT id FROM imports WHERE status='COMPLETED' ORDER BY completed_at DESC LIMIT 5
  )
  UPDATE imports SET source_file = NULL WHERE id NOT IN (...)
COMMIT
```

If anything fails, the whole transaction rolls back AND we best-effort mark the import row `FAILED` with the error in `preview_summary.error`.

> **Why one audit row, not one per product?** The brief — bulk operations of thousands of rows would spam the timeline if logged individually. The IMPORT row carries `metadata = { filename, rowCount, created, updated, deactivated, errors, importId }`. Rollback uses the snapshot, not audit rows, so per-product audit isn't needed for restoration.

---

## Rollback math

Rollback restores the pre-import state **except for fields manually edited after the import**.

For each `import_snapshots` row (one per product that existed at import time):

1. Pull a skip-list from `audit_log`:
   ```
   SELECT DISTINCT field_changed FROM audit_log
   WHERE entity_type = 'product'
     AND entity_id = $product_id
     AND created_at > $import.completed_at
     AND action_type IN ('PRODUCT_UPDATED','QUANTITY_UPDATED','PRODUCT_DEACTIVATED','PRODUCT_REACTIVATED')
   ```
2. Build a patch that contains every restorable column **NOT in the skip-list**. Persist with `version = version + 1`.

For products **created by this import** (currently exist, NOT in this snapshot, `created_at` falls within `[started_at, completed_at]`):
- If `is_active` was not manually toggled after the import → deactivate them. We never hard-delete (audit history may exist).

For products **deactivated by this import** — handled implicitly by the snapshot restore: snapshot says `is_active = true`, current says `false`, and `is_active` is not in the skip-list → `is_active` becomes `true` again.

All wrapped in a single transaction. On any error, the entire rollback rolls back. The rollback writes **one** `IMPORT` audit row with `metadata = { rollback: true, originalImportId, productsRestored, productsDeactivated, fieldsSkippedDueToManualEdits }`.

> **Important.** Snapshots and the source file are kept only for the **5 most recent COMPLETED imports**. The rollback button is disabled for older imports (`importsWithSnapshots()` query checks the `import_snapshots` table). After rollback, the snapshot is **not** deleted — so an admin can re-roll-forward or roll-back-the-rollback in a future phase.

---

## Concurrency model

| Scenario | Behavior |
| --- | --- |
| Two admins upload at the same time | Second insert hits the partial unique index → `PENDING_EXISTS` error |
| Admin double-clicks Confirm | `FOR UPDATE` + status guard. Second click sees status `COMPLETED` and returns `WRONG_STATUS` (no second execute) |
| Manual quantity edit during import | Blocked: import's `FOR UPDATE` locks dominate. Inline edit waits, then sees the bumped version and toasts `STALE_VERSION` |
| Rollback when product is hard-deleted | Defensive: snapshot row is skipped (we never hard-delete in this app, so this is belt-and-suspenders) |

---

## Performance

Targets for ~5,000-row imports on Vercel Postgres / Neon:
- Snapshot phase (chunked INSERT) — ~1–2 s
- Upsert phase (chunked `ON CONFLICT`) — ~3–5 s
- Deactivate phase (single bulk UPDATE) — well under 1 s
- Audit + prune — negligible

Total typically 5–8 s, well within the 60 s `maxDuration` the preview page sets.

### Chunking

Both the snapshot INSERT and the `ON CONFLICT` upsert iterate the input in batches via `lib/db/batch.ts`. Default `hardCap = 500` rows per batch, calculated so the worst case stays under 90% of Postgres's 65,535-parameter cap (21 params per row × 500 = 10,500). Each batch logs a one-line progress message to the server terminal:

```
[import abc-…] snapshot batch 3/10 (500 rows)
[import abc-…] upsert batch 7/10 (500 rows)
```

Useful for pinpointing which batch failed if something goes wrong later in the transaction. All batches run inside the same `db.transaction` — atomicity is preserved.

### Vercel function timeout — Pro plan recommended

The preview page sets `export const maxDuration = 60`. Vercel honors this on Pro, but **Hobby plans cap serverless functions at 10 seconds regardless of the hint**. For imports over ~1,500 rows, a Vercel Pro plan is recommended; Hobby's 10-second ceiling is likely insufficient.

Local `npm run dev` has no timeout, so dev-machine imports of any size will finish.

If an import does time out on Hobby:
- The transaction rolls back automatically — nothing is partially applied
- The `imports` row is left in `PENDING` status; the user can cancel and re-upload, or hit the same preview URL after upgrading their plan

Anything significantly slower than the targets above is a sign that the indexes from Phase 2 / 3 were dropped — start with `EXPLAIN ANALYZE` on the upsert SELECT.

---

## File map

```
lib/excel/
  schema.ts         ← canonical column → DB field map, Zod ParsedRow
  parse.ts          ← exceljs reader, header normalization, dedupe, row-level Zod
  classify.ts       ← compare parsed rows vs current DB → new / updates / deactivations
  write.ts          ← exceljs workbook builder for export
  errors-csv.ts     ← small helper for the preview-page "Download errors CSV" button

lib/imports/
  queries.ts        ← listImports, getImport, getPendingImport, importsWithSnapshots
  rollback.ts       ← computeRollbackPlan + executeRollback (the riskiest math)

app/(dashboard)/inventory/import/
  actions.ts                              ← upload / cancel / execute / rollback
  export-action.ts                        ← exportInventoryToExcel (returns base64 xlsx)
  page.tsx                                ← upload landing page + recent imports
  history/page.tsx                        ← full import history
  [id]/preview/page.tsx                   ← preview + confirm (maxDuration = 60)
  [id]/preview/_components/
    confirm-bar.tsx                       ← cancel + confirm buttons
    errors-download.tsx                   ← inline CSV download for error rows
  _components/
    upload-form.tsx                       ← drop-zone + size + extension checks
    recent-imports-table.tsx              ← shared by landing + history
    import-status-badge.tsx               ← coloured status pill
    rollback-button.tsx                   ← rollback dialog with skip-list preview
    fetch-rollback-plan.ts                ← server action behind the dialog
```

### Modified

- `lib/db/schema.ts` — adds `imports`, `import_snapshots`, `importStatusEnum`, `bytea` customType
- `lib/auth/permissions.ts` — 4 new permissions; role matrix updated
- `next.config.ts` — `bodySizeLimit: "10mb"`
- `app/(dashboard)/inventory/_components/action-buttons.tsx` — Export becomes a dropdown wired to the action; Import becomes a `<Link>` to `/inventory/import`
- `package.json` — adds `exceljs`

---

## How to extend the canonical schema

Adding a new column is intentionally a code change (the schema IS the template — there's no per-import mapping UI):

1. Add the column to `products` in `lib/db/schema.ts` and migrate.
2. Add it to `EXCEL_COLUMNS` (header + DB-field name) in `lib/excel/schema.ts`.
3. Extend `parsedRowSchema` with a Zod field — required, optional, coerced, whatever fits.
4. Add it to the `diffCount()` and snapshot copy in `lib/excel/classify.ts` and `actions.ts`.
5. Extend `RESTORABLE_COLUMNS` + `COLUMN_TO_FIELD` in `lib/imports/rollback.ts` so rollback knows to restore it.

That's it — export, preview, audit, retention all just work because they iterate the central column lists.

---

## What's intentionally NOT here

- ❌ CSV import / export of products (xlsx only — the audit log timeline still exports CSV)
- ❌ Real-time progress bar during execute (we surface a "Confirming…" state and that's it — the operation is fast enough to not need granular progress)
- ❌ Per-import upload-time mapping UI (the canonical schema IS the template)
- ❌ Hard delete (still soft-delete only)
- ❌ Snapshot retention longer than 5 — historical imports keep their `imports` row with stats, but the file blob and per-product snapshots are pruned
