import { and, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLog,
  imports,
  importSnapshots,
  products,
  type Product,
} from "@/lib/db/schema";

// ---------------------------------------------------------------------------
// Rollback math: determine which DB column changes the rollback may make,
// what stays as-is due to manual edits after the import, and which products
// must be deactivated (they were created BY this import).
// ---------------------------------------------------------------------------

/**
 * Audit action types that represent a manual product change AFTER the import.
 * An entry of one of these types whose `created_at > completed_at` and whose
 * `field_changed` is set tells us "leave this field alone during rollback."
 */
export const MANUAL_EDIT_ACTIONS = [
  "PRODUCT_UPDATED",
  "QUANTITY_UPDATED",
  "PRODUCT_DEACTIVATED",
  "PRODUCT_REACTIVATED",
] as const;

/** All snapshot column names whose values can be restored. */
export const RESTORABLE_COLUMNS = [
  "brand",
  "category",
  "season",
  "product_name",
  "gl_color",
  "savanna_color",
  "size",
  "price",
  "vendor_code",
  "gl_barcode",
  "gl_barcode_2",
  "savanna_barcode",
  "stock_mainshop",
  "stock_website",
  "stock_retailer",
  "sold",
  "notes",
  "is_active",
] as const;

/** DB column name → JS field name on Product. */
const COLUMN_TO_FIELD: Record<string, keyof Product> = {
  brand: "brand",
  category: "category",
  season: "season",
  product_name: "productName",
  gl_color: "glColor",
  savanna_color: "savannaColor",
  size: "size",
  price: "price",
  vendor_code: "vendorCode",
  gl_barcode: "glBarcode",
  gl_barcode_2: "glBarcode2",
  savanna_barcode: "savannaBarcode",
  stock_mainshop: "stockMainshop",
  stock_website: "stockWebsite",
  stock_retailer: "stockRetailer",
  sold: "sold",
  notes: "notes",
  is_active: "isActive",
};

/** Inverse: JS field on Product → DB column. */
const FIELD_TO_COLUMN: Record<string, string> = Object.fromEntries(
  Object.entries(COLUMN_TO_FIELD).map(([col, field]) => [field, col]),
);

/**
 * Legacy DB column name → current name. Audit-log rows written before a
 * column rename still carry the old name in `field_changed`; the rollback
 * skip-list needs to recognise them under the current name.
 */
const LEGACY_COLUMN_NAMES: Record<string, string> = {
  internal_barcode: "gl_barcode_2",
};

function normalizeLegacyColumnName(col: string): string {
  return LEGACY_COLUMN_NAMES[col] ?? col;
}

export interface RollbackPlan {
  importId: string;
  importFilename: string;
  importCompletedAt: Date;
  /** Snapshots whose products still exist and whose at least one field will be touched. */
  restoreCount: number;
  /** Products created by this import (not in snapshot, created within the import window). */
  productsToDeactivateCount: number;
  /** Products that were active in the snapshot but deactivated by the import — restoring is_active reactivates them. */
  productsToReactivateCount: number;
  /** Per-product summary of fields skipped due to manual edits. */
  productsWithManualEdits: number;
  totalManualEditsSkipped: number;
}

export interface PerProductSkipList {
  productId: string;
  /** DB column names the rollback will leave alone. */
  skipColumns: Set<string>;
}

/**
 * Compute the rollback plan: for each snapshot row, look up audit_log entries
 * after `completed_at` and collect the `field_changed` values into a skip-list.
 * Returns aggregate counts for the preview UI plus the raw per-product map.
 */
export async function computeRollbackPlan(
  importId: string,
): Promise<{ plan: RollbackPlan; perProductSkip: Map<string, Set<string>> }> {
  const [importRow] = await db.select().from(imports).where(eq(imports.id, importId));
  if (!importRow) throw new Error("Import not found");
  if (!importRow.completedAt || !importRow.startedAt) {
    throw new Error("Import has no completed_at / started_at — cannot roll back");
  }

  const snaps = await db
    .select()
    .from(importSnapshots)
    .where(eq(importSnapshots.importId, importId));

  if (snaps.length === 0 && importRow.status !== "COMPLETED") {
    throw new Error("No snapshots available for this import");
  }

  // All product IDs in the snapshot.
  const snapshotIds = snaps.map((s) => s.productId);

  // ---- Manual-edit skip-list, per product ------------------------------
  // Pull every relevant audit entry in one query; bucket per product.
  const skipMap = new Map<string, Set<string>>();
  if (snapshotIds.length > 0) {
    const auditRows = await db
      .select({
        entityId: auditLog.entityId,
        fieldChanged: auditLog.fieldChanged,
      })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entityType, "product"),
          inArray(auditLog.entityId, snapshotIds),
          inArray(auditLog.actionType, [...MANUAL_EDIT_ACTIONS]),
          gt(auditLog.createdAt, importRow.completedAt),
          isNotNull(auditLog.fieldChanged),
        ),
      );
    for (const r of auditRows) {
      if (!r.entityId || !r.fieldChanged) continue;
      const set = skipMap.get(r.entityId) ?? new Set<string>();
      // Backward compat: audit rows written before the internal_barcode →
      // gl_barcode_2 rename store the old column name. Treat them as the new
      // one when building the skip-set so post-rename rollbacks still
      // preserve manual edits made before the rename.
      set.add(normalizeLegacyColumnName(r.fieldChanged));
      skipMap.set(r.entityId, set);
    }
  }

  // ---- "Created by this import" detection -------------------------------
  // Anything in `products` whose `created_at` falls inside the import window
  // and which is NOT in the snapshot was created by the import.
  const createdByImport = await db
    .select({ id: products.id, createdAt: products.createdAt })
    .from(products)
    .where(
      and(
        sql`${products.createdAt} >= ${importRow.startedAt}`,
        sql`${products.createdAt} <= ${importRow.completedAt}`,
      ),
    );

  const snapshotIdSet = new Set(snapshotIds);
  const toDeactivate = createdByImport
    .filter((r) => !snapshotIdSet.has(r.id))
    .map((r) => r.id);

  // ---- Restore-vs-reactivate stats --------------------------------------
  let restoreCount = 0;
  let reactivateCount = 0;
  let productsWithManualEdits = 0;
  let totalManualEditsSkipped = 0;

  // Need current products state to check is_active.
  const currentRows = snapshotIds.length
    ? await db
        .select({ id: products.id, isActive: products.isActive })
        .from(products)
        .where(inArray(products.id, snapshotIds))
    : [];
  const currentActive = new Map<string, boolean>();
  for (const r of currentRows) currentActive.set(r.id, r.isActive);

  for (const snap of snaps) {
    const skips = skipMap.get(snap.productId);
    if (skips && skips.size > 0) {
      productsWithManualEdits++;
      totalManualEditsSkipped += skips.size;
    }

    // Will any column actually be restored? (If the entire restorable set is in
    // the skip-list AND the row isn't being reactivated, it's a no-op.)
    const allSkipped = skips ? RESTORABLE_COLUMNS.every((c) => skips.has(c)) : false;
    if (!allSkipped) restoreCount++;

    // Reactivation: snapshot was active, current is inactive, and is_active is NOT in skip list.
    if (
      snap.isActive &&
      currentActive.get(snap.productId) === false &&
      !(skips?.has("is_active") ?? false)
    ) {
      reactivateCount++;
    }
  }

  const plan: RollbackPlan = {
    importId: importRow.id,
    importFilename: importRow.filename,
    importCompletedAt: importRow.completedAt,
    restoreCount,
    productsToDeactivateCount: toDeactivate.length,
    productsToReactivateCount: reactivateCount,
    productsWithManualEdits,
    totalManualEditsSkipped,
  };

  return { plan, perProductSkip: skipMap };
}

// ---------------------------------------------------------------------------
// Execute the rollback in a single transaction.
// ---------------------------------------------------------------------------

export interface RollbackExecutionResult {
  productsRestored: number;
  productsDeactivated: number;
  fieldsSkipped: number;
}

interface ActorContext {
  id: string;
  email: string;
}

export async function executeRollback(
  importId: string,
  actor: ActorContext,
): Promise<RollbackExecutionResult> {
  const { plan, perProductSkip } = await computeRollbackPlan(importId);

  return await db.transaction(async (tx) => {
    const [importRow] = await tx
      .select()
      .from(imports)
      .where(eq(imports.id, importId))
      .for("update");
    if (!importRow) throw new Error("Import disappeared during rollback");
    if (importRow.status !== "COMPLETED") {
      throw new Error(
        `Cannot roll back import in status ${importRow.status}`,
      );
    }
    if (!importRow.completedAt || !importRow.startedAt) {
      throw new Error("Import has no timing — cannot roll back");
    }

    const snaps = await tx
      .select()
      .from(importSnapshots)
      .where(eq(importSnapshots.importId, importId));

    let productsRestored = 0;
    let fieldsSkipped = 0;

    // Restore each snapshot row.
    for (const snap of snaps) {
      const skips = perProductSkip.get(snap.productId) ?? new Set<string>();
      fieldsSkipped += skips.size;

      const patch: Record<string, unknown> = {};
      for (const col of RESTORABLE_COLUMNS) {
        if (skips.has(col)) continue;
        const field = COLUMN_TO_FIELD[col];
        patch[field] = (snap as unknown as Record<string, unknown>)[field];
      }

      // Always reset deactivated_at/by if we're touching is_active.
      if (!skips.has("is_active")) {
        if (snap.isActive) {
          patch.deactivatedAt = null;
          patch.deactivatedBy = null;
        } else {
          // Rolling forward into a deactivated state — preserve who/when
          // would normally be set; for rollback, use the actor + now.
          patch.deactivatedAt = new Date();
          patch.deactivatedBy = actor.id;
        }
      }

      if (Object.keys(patch).length === 0) continue;

      // Lock the row and bump version so any concurrent reader notices.
      const [current] = await tx
        .select({ version: products.version })
        .from(products)
        .where(eq(products.id, snap.productId))
        .for("update");
      if (!current) continue; // product hard-deleted somehow — skip defensively

      patch.version = current.version + 1;
      patch.updatedAt = new Date();
      patch.updatedBy = actor.id;

      await tx.update(products).set(patch).where(eq(products.id, snap.productId));
      productsRestored++;
    }

    // Deactivate products that were CREATED by this import.
    const createdByImport = await tx
      .select({ id: products.id, version: products.version })
      .from(products)
      .where(
        and(
          sql`${products.createdAt} >= ${importRow.startedAt}`,
          sql`${products.createdAt} <= ${importRow.completedAt}`,
        ),
      );
    const snapshotIdSet = new Set(snaps.map((s) => s.productId));
    const targets = createdByImport.filter((r) => !snapshotIdSet.has(r.id));

    if (targets.length > 0) {
      for (const r of targets) {
        // Skip if the user manually edited is_active after import.
        // (perProductSkip only has entries for products in the snapshot; new
        // products by definition aren't there. But the user may have
        // toggled is_active on them after creation.)
        const newSkips = await tx
          .select({ field: auditLog.fieldChanged })
          .from(auditLog)
          .where(
            and(
              eq(auditLog.entityType, "product"),
              eq(auditLog.entityId, r.id),
              gt(auditLog.createdAt, importRow.completedAt),
              eq(auditLog.fieldChanged, "is_active"),
            ),
          )
          .limit(1);
        if (newSkips.length > 0) continue;

        await tx
          .update(products)
          .set({
            isActive: false,
            deactivatedAt: new Date(),
            deactivatedBy: actor.id,
            version: r.version + 1,
            updatedAt: new Date(),
            updatedBy: actor.id,
          })
          .where(eq(products.id, r.id));
      }
    }

    // Mark the import as rolled back.
    await tx
      .update(imports)
      .set({
        status: "ROLLED_BACK",
        rolledBackAt: new Date(),
        rolledBackBy: actor.id,
      })
      .where(eq(imports.id, importId));

    // Single audit row summarising the rollback.
    await tx.insert(auditLog).values({
      userId: actor.id,
      userEmailSnapshot: actor.email,
      actionType: "IMPORT",
      entityType: "system",
      entityId: importId,
      metadata: {
        rollback: true,
        originalImportId: importId,
        filename: importRow.filename,
        productsRestored,
        productsDeactivated: targets.length,
        fieldsSkippedDueToManualEdits: fieldsSkipped,
      },
    });

    return {
      productsRestored,
      productsDeactivated: targets.length,
      fieldsSkipped,
    };
  });
}

export { FIELD_TO_COLUMN, COLUMN_TO_FIELD };
