# SAVANNA Inventory — Phase 4: Timeline

A read-only feed over `audit_log` with grouping, role-aware filtering, search, date ranges, and CSV export. No mutations. No new migrations — Phase 3 already added `correlation_id` and indexes.

---

## Setup

No setup beyond a working Phase 3 install. Sign in, click **Timeline** in the sidebar.

```bash
npm run dev
```

---

## Role visibility matrix

| Role             | Page access | What they see                                                                                          | Filters available                       |
| ---------------- | :---------: | ------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| VIEWER           | 403         | nothing                                                                                                | —                                       |
| EDITOR_QUANTITY  | ✅           | **own** `QUANTITY_UPDATED` / `LOGIN` / `IMPORT` / `EXPORT` only                                        | search, action, date                    |
| EDITOR_FULL      | ✅           | all `PRODUCT_*` + `QUANTITY_UPDATED` + `IMPORT` / `EXPORT` (any user) + **own** `LOGIN`                | search, action, date                    |
| ADMIN            | ✅           | everything, including `USER_*` rows                                                                    | search, action, **user**, date          |

Enforcement is in two layers — both server-side, no client trust:

1. **Permission gate** in `app/(dashboard)/timeline/page.tsx` — `can(role, 'audit:read_own')` → redirect to `/forbidden` for VIEWER.
2. **Query predicate** in `buildRoleConditions()` (`lib/audit/queries.ts`) — applied to every WHERE, so even a hand-crafted URL can't widen the result.

The `actions` URL param is intersected with the visible set in `buildBaseConditions()`. A user requesting `?action=USER_CREATED` when they don't have `audit:read_all` simply sees zero results.

---

## Grouping query (the centerpiece)

Multiple audit rows that share a `correlation_id` collapse into one timeline entry. Rows with `correlation_id IS NULL` form a group of one (the row's own `id` is the group key).

```ts
const groupKey = sql<string>`coalesce(${auditLog.correlationId}, ${auditLog.id})`;
```

The query runs in three steps inside `listAuditEntries`:

1. **Distinct group keys page** (`groupBy(groupKey)`, ordered by `MAX(created_at) DESC`) with `LIMIT pageSize + 1` so we know `hasMore` without a follow-up count.
2. **Total distinct groups** — separate `SELECT COUNT(DISTINCT coalesce(correlation_id, id))::int` so pagination knows the upper bound.
3. **All rows** for the chosen group keys, joined to `users` for actor info. The map-assembly step in app code preserves step-1 ordering and sorts entries within each group oldest-first (so "field 1, field 2, field 3" reads in commit order).

Steps 1 + 2 + 3 run in parallel via `Promise.all`. On the existing `audit_log_created_at_idx` + `audit_log_correlation_id_idx`, this stays well under 100 ms with low-thousands of entries.

> **Why step 2 isn't `count(*) OVER()` from step 1**: that windowed count is computed against the post-aggregate set after LIMIT/OFFSET, not the filtered set. Easier to make a separate exact count.

---

## URL contract

| Param      | Type                                            | Example                                  |
| ---------- | ----------------------------------------------- | ---------------------------------------- |
| `q`        | string                                          | `?q=zaina`                                |
| `action`   | comma-separated `AuditActionType` values        | `?action=QUANTITY_UPDATED,PRODUCT_UPDATED` |
| `user`     | comma-separated user UUIDs (ADMIN only)         | `?user=ab12...,cd34...`                   |
| `range`    | `today` / `7d` / `30d` / `month` / `custom`     | `?range=7d`                               |
| `from`     | ISO date `YYYY-MM-DD` (used when `range=custom` or alone) | `?from=2026-04-01`         |
| `to`       | ISO date `YYYY-MM-DD`                           | `?to=2026-04-30`                          |
| `page`     | integer ≥ 1                                     | `?page=3`                                 |
| `pageSize` | one of `25`, `50`, `100`                        | `?pageSize=100`                           |

Defaults are stripped from the URL by `buildAuditSearchParams`.

Day-boundary handling: `resolveDateRange` returns `start-of-day` for `from` and `end-of-day` for `to` in the server's timezone (Vercel = UTC). For most uses this is fine; auditors needing strict per-tz boundaries can use ISO instants in a follow-up phase.

---

## CSV export

`GET /timeline/export?<same filters as the page>` — handled by `app/(dashboard)/timeline/export/route.ts`.

- Permission: `audit:export` (ADMIN + EDITOR_FULL).
- Re-uses `listAuditEntries` with `pageSize = 10001` to detect overflow without an extra count.
- Returns `text/csv` with `Content-Disposition: attachment`.
- Cap: **10,000 raw rows**. Over the cap → `413 Payload Too Large` with `{ code: "TOO_LARGE" }`. The button toasts "Refine filters to under 10,000 entries to export." (Note: 10k *rows*, not 10k *groups* — a single multi-field save can produce several rows.)
- Writes one `EXPORT` row to `audit_log` with `metadata = { rowCount, filters }`. The export will then itself appear in the next refresh of the timeline.
- Failure to write the audit row does NOT fail the download — it's logged server-side. The download is what the user asked for; missing the audit row is a server-side ops concern.

CSV columns (order matters; existing auditors can rely on it):

```
timestamp, actor_name, actor_email, action_type, entity_type,
entity_display, field_changed, old_value, new_value, correlation_id
```

`entity_display` is the metadata `productName` snapshot (or the user email for `USER_*` rows) — useful when the product was later renamed.

---

## How to add a new action type to the timeline

Suppose Phase 5 introduces `STOCKTAKE_OPENED`:

1. **Schema** — add the enum value in `lib/db/schema.ts` → `auditActionEnum`. Generate + apply migration. (Existing migrations stay; this is additive.)
2. **Constants** — extend three places in `lib/audit/constants.ts`:
   - `VISIBLE_ACTIONS_FOR_ROLE` — which roles can see it (probably ADMIN + EDITOR_FULL).
   - `ACTION_LABELS` — the human label for the filter dropdown.
   - `ACTION_TONE` — the dot colour (e.g. `"blue"`).
3. **Role conditions** — in `lib/audit/queries.ts` → `buildRoleConditions`, add the action to whichever `inArray(...)` lists should match it.
4. **Header line / body line** — extend `headerLine()` and `bodyLine()` in `audit-group-item.tsx` with a `case "STOCKTAKE_OPENED":` returning the right phrase.
5. Write to `audit_log` from the producer code, with a `correlation_id` if multiple rows are involved.

That's it — the rest (grouping, day buckets, filters, expand, CSV) all just work because they read from a generic `AuditGroup` shape.

---

## Files added

```
lib/audit/
  constants.ts     ← visible-actions matrix, labels, tones, date presets
  queries.ts       ← listAuditEntries + listAuditUsers + buildRoleConditions
  url-params.ts    ← parser / builder / resolveDateRange

app/(dashboard)/timeline/
  page.tsx                              ← RSC page; auth gate + parallel query
  loading.tsx                           ← skeleton
  export/route.ts                       ← CSV GET handler, ADMIN/EDITOR_FULL
  _components/
    audit-feed.tsx                      ← day-bucketed, sticky day-headers
    audit-filters.tsx                   ← action / user / date popovers
    audit-group-item.tsx                ← one entry with <details> expand
    audit-pagination.tsx                ← numbered + page-size select
    audit-search.tsx                    ← debounced URL-synced search
    audit-time.tsx                      ← locale/tz-aware client-only renderer
    export-csv-button.tsx               ← fetch /timeline/export + download blob
    use-audit-params.ts                 ← hook (router.push wrapped in transition)
```

### Modified

- `lib/auth/permissions.ts` — adds `audit:read_own / read_product / read_all / export`.
- `app/(dashboard)/sidebar.tsx` — Timeline link is permission-gated; hidden for VIEWER.

---

## What's intentionally NOT here

- ❌ Editing or deleting audit entries (append-only forever)
- ❌ Excel import / export of **products** (Phase 5; this is just CSV of audit rows)
- ❌ Email / webhook alerts (out of scope)
- ❌ Audit log for VIEW actions — we log mutations and `LOGIN` only
- ❌ Full-text trigram index on `metadata->>'productName'` — search uses ILIKE, which is fast at our scale. Add the GIN index from the brief only if `EXPLAIN ANALYZE` shows it's needed.
