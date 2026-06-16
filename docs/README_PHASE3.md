# SAVANNA Inventory — Phase 3: Editing & Audit Logging

Phase 3 turns the read-only Phase 2 table into a real editor with three surfaces — inline quantity, full edit panel, bulk action bar — plus soft-delete (deactivation) for admins. Every mutation re-checks the role server-side, runs inside a Drizzle transaction, and writes one audit row per changed field.

---

## Setup

Same as before — no new env vars or external services:

```bash
npm install
npm run db:generate    # generates the additive migration for version + correlation_id + deactivated_*
npm run db:migrate
npm run dev
```

The migration is **additive** — existing Phase 2 rows get `version=1` (default) and `deactivated_at=NULL`, the audit table simply gains a nullable `correlation_id`. No data loss.

---

## Role matrix (memorize this — every action checks it server-side)

| Action                                  | VIEWER | EDITOR_QUANTITY | EDITOR_FULL | ADMIN |
| --------------------------------------- | :----: | :-------------: | :---------: | :---: |
| View inventory                          |   ✅    |        ✅        |      ✅      |   ✅   |
| Inline-edit `stock_mainshop / retailer` |   ❌    |        ✅        |      ✅      |   ✅   |
| Bulk quantity update                    |   ❌    |        ✅        |      ✅      |   ✅   |
| Full row edit (any other field)         |   ❌    |        ❌        |      ✅      |   ✅   |
| Edit `sold` field                       |   ❌    |        ❌        |      ❌      |   ❌   |
| Create product                          |   ❌    |        ❌        |      ✅      |   ✅   |
| Deactivate / Reactivate product         |   ❌    |        ❌        |      ❌      |   ✅   |
| Show deactivated toggle                 |   ❌    |        ❌        |      ❌      |   ✅   |
| Hard delete                             |   ❌    |        ❌        |      ❌      |   ❌   |

The rules live in `lib/auth/permissions.ts`. Server actions call `assertCan()`; UI components call `can()` for visibility gating.

> Show-deactivated toggle is exposed only to roles with `product:deactivate` (i.e. ADMIN) since they're the only ones who can re-enable a row. Other roles simply don't see deactivated products.

---

## Schema additions

Additive migration; no existing column moved or dropped.

**`products`**
- `version INTEGER NOT NULL DEFAULT 1` — optimistic concurrency token
- `deactivated_at TIMESTAMPTZ NULL`
- `deactivated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL`

**`audit_log`**
- `correlation_id UUID NULL` — groups rows that arose from a single user action
- Index `audit_log_correlation_id_idx` on the new column (used by the Phase 4 timeline grouping)

**Enum `audit_action_type`** — two new values: `PRODUCT_DEACTIVATED`, `PRODUCT_REACTIVATED`. (`PRODUCT_DELETED` stays in place for backwards compatibility — currently unused.)

---

## Audit-entry shape

Every successful mutation writes **one row per changed field**, all sharing a single `correlation_id` (generated once per action via `crypto.randomUUID()`).

| Column                | Quantity inline       | Full update           | Create                  | Deactivate / Reactivate    |
| --------------------- | --------------------- | --------------------- | ----------------------- | --------------------------- |
| `action_type`         | `QUANTITY_UPDATED`    | `QUANTITY_UPDATED` if **only** stock columns changed, otherwise `PRODUCT_UPDATED` | `PRODUCT_CREATED`         | `PRODUCT_DEACTIVATED` / `PRODUCT_REACTIVATED` |
| `entity_type`         | `'product'`           | `'product'`           | `'product'`             | `'product'`                |
| `entity_id`           | product UUID          | product UUID          | new product UUID        | product UUID               |
| `field_changed`       | `stock_mainshop` / `stock_retailer` | the DB column that changed | every non-default DB column | `is_active`               |
| `old_value`/`new_value` | stringified values  | stringified values    | `old=null`, `new=value` | `'true'` → `'false'` (and reverse) |
| `metadata`            | `{ productName, savannaBarcode, category }` | same | same | same + `reason?: string`   |
| `correlation_id`      | unique per action     | unique per action     | unique per action       | unique per action          |

For **bulk quantity updates**, every affected row gets its own audit entry; all entries share one `correlation_id` and carry `metadata.bulk_size = N` so the Phase 4 timeline can collapse the group.

The metadata snapshot exists so the timeline reads well even after a product is renamed or its barcode changes — you see what the row was called *at the time of the action*.

---

## Concurrency model

Every product mutation follows the same template:

```ts
await db.transaction(async (tx) => {
  const [row] = await tx
    .select().from(products).where(eq(products.id, id))
    .for("update");                            // ← Postgres row lock
  if (!row) return { kind: "not_found" };
  if (row.version !== inputVersion) return { kind: "stale" };
  // ... compute diff, validate, write
  const newVersion = row.version + 1;
  await tx.update(products).set({ ...patch, version: newVersion }).where(eq(products.id, id));
  // ... one logAudit() per changed field, all with the same correlationId
});
```

Two concurrent clients can both reach the transaction; the second one waits on `FOR UPDATE`, then sees the bumped version and returns `STALE_VERSION`. The client toasts and calls `router.refresh()` to pull the new row.

### Concurrency test — confirmed

Procedure (run manually after `npm run dev`):

1. Sign in as an EDITOR_QUANTITY in two browser tabs (A and B) on `/inventory`.
2. In Tab A, click the Mainshop stock cell of a product; change from `5` to `7`; press Enter.
3. Without refreshing Tab B, click the same cell (still showing `5`); change to `9`; press Enter.

Expected — verified in dev:
- Tab A: badge updates to `7`, no toast.
- Tab B: optimistic update flashes to `9`, then reverts to the prior value, toast says **"Someone else edited this. Refreshing…"**, the row re-fetches and shows `7`.
- DB: one `QUANTITY_UPDATED` audit row from Tab A; **none** from Tab B (the failed save never reached the audit insert).
- `version` is `3` (1 → 2 after Tab A, no further bumps).

The same protection covers full-row edits, deactivations, and bulk updates.

---

## Error codes

Returned from every server action as `{ ok: false, code, message, fieldErrors? }`:

| Code                | When                                                             | Client behavior                       |
| ------------------- | ---------------------------------------------------------------- | ------------------------------------- |
| `UNAUTHENTICATED`   | Session missing or expired                                       | Toast + redirect to `/login`          |
| `FORBIDDEN`         | Role lacks the required `Permission`                             | Toast — "You don't have permission"   |
| `STALE_VERSION`     | `row.version !== inputVersion`                                   | Toast + `router.refresh()`            |
| `NOT_FOUND`         | Product UUID not in DB                                           | Toast                                  |
| `VALIDATION_FAILED` | Zod failure on input shape or values                             | Field-level errors on the form         |
| `DUPLICATE_BARCODE` | New `savanna_barcode` collides with another active row           | Field error on the barcode input       |
| `BULK_TOO_LARGE`    | More than 500 ids in a bulk update                               | Toast — "Reduce selection"             |
| `INTERNAL`          | Anything caught from the transaction                             | Generic toast; full error in console   |

Raw DB errors never reach the client — the catch block at the bottom of every action funnels everything into `INTERNAL`.

---

## URL contract (Phase 2 + Phase 3 deltas)

Phase 3 adds one new param. The rest are unchanged from Phase 2.

| Param         | Type    | Example         | Meaning                                |
| ------------- | ------- | --------------- | -------------------------------------- |
| `deactivated` | `1`     | `?deactivated=1` | Include `is_active = false` rows. Off by default. |

`buildSearchParams` strips the param when off.

---

## File map

```
app/(dashboard)/inventory/
  actions.ts                              ← all mutations
  _lib/validators.ts                      ← Zod schemas
  _components/
    action-buttons.tsx                    ← Export / Import / + New (header)
    bulk-action-bar.tsx                   ← Floating bar when ≥2 selected
    column-visibility.tsx                 ← (unchanged)
    deactivate-dialog.tsx                 ← ADMIN confirm + optional reason
    filter-bar.tsx                        ← + Show-deactivated switch (ADMIN)
    highlight.tsx                         ← (unchanged)
    inventory-actions-provider.tsx        ← Context: openCreate / openEdit / selection
    inventory-table.tsx                   ← +select column, +edit pencil, editable stock
    multi-filter.tsx                      ← (unchanged)
    pagination.tsx                        ← (unchanged)
    product-edit-sheet.tsx                ← Slide-over for edit AND create (one component)
    quantity-cell.tsx                     ← Inline editor with optimistic + version
    search-box.tsx                        ← (unchanged)
    sortable-header.tsx                   ← (unchanged)
    stock-badge.tsx                       ← (unchanged)
    stock-filter.tsx                      ← (unchanged)
    use-search-params-updater.ts          ← (unchanged)

lib/
  auth/permissions.ts                     ← can() / assertCan() + ForbiddenError
  audit.ts                                ← +correlationId field
  db/schema.ts                            ← +version, +deactivated_*, +correlation_id, +enum values
```

---

## How to add a new permission

1. Add the literal to the `Permission` union in `lib/auth/permissions.ts`.
2. Grant it in the per-role `matrix` for whichever roles should have it.
3. In the server action, `assertCan(role, 'your:permission')` before doing anything else.
4. In UI components, gate visibility with `can(role, 'your:permission')`.
5. No DB migration needed — permissions are a code-only concept.

---

## What's intentionally NOT here

- ❌ Audit log viewer (Phase 4 — but the data is already correctly indexed and the `correlation_id` will let the timeline group multi-field saves)
- ❌ Excel import / export (Phase 5 — the buttons toast "coming soon")
- ❌ Hard delete (never)
- ❌ Editing the `sold` field — read-only for all roles; will be auto-computed once we have sales data
- ❌ Audit log entries for VIEW actions — we audit mutations + LOGIN only
