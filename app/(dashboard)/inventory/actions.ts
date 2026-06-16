"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { products, type Product } from "@/lib/db/schema";
import { auth } from "@/lib/auth";
import { assertCan, ForbiddenError } from "@/lib/auth/permissions";
import { logAudit } from "@/lib/audit";
import {
  bulkQuantitySchema,
  deactivateSchema,
  productInputSchema,
  reactivateSchema,
  updateProductSchema,
  updateQuantitySchema,
  updateSoldSchema,
  type ProductInput,
  type QuantityField,
} from "./_lib/validators";
import type { UserRole } from "@/lib/db/schema";

// ---------------------------------------------------------------------------
// Result shape — all client-callable actions return one of these.
// ---------------------------------------------------------------------------

export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "STALE_VERSION"
  | "NOT_FOUND"
  | "VALIDATION_FAILED"
  | "DUPLICATE_BARCODE"
  | "BULK_TOO_LARGE"
  | "INTERNAL";

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: ErrorCode; message: string; fieldErrors?: Record<string, string> };

const messages: Record<ErrorCode, string> = {
  UNAUTHENTICATED: "Your session has expired. Please sign in again.",
  FORBIDDEN: "You don't have permission to do that.",
  STALE_VERSION:
    "Someone else edited this product. Please refresh and try again.",
  NOT_FOUND: "Product not found.",
  VALIDATION_FAILED: "Please fix the highlighted fields.",
  DUPLICATE_BARCODE: "That Savanna barcode is already in use.",
  BULK_TOO_LARGE: "Too many rows selected. Reduce to 500 or fewer.",
  INTERNAL: "Something went wrong. Try again — if it persists, contact admin.",
};

type ActionFailure = {
  ok: false;
  code: ErrorCode;
  message: string;
  fieldErrors?: Record<string, string>;
};

function fail(code: ErrorCode, fieldErrors?: Record<string, string>): ActionFailure {
  return { ok: false, code, message: messages[code], fieldErrors };
}

function zodToFieldErrors(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const k = issue.path.join(".");
    if (!out[k]) out[k] = issue.message;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Session / actor helpers.
// ---------------------------------------------------------------------------

interface Actor {
  id: string;
  email: string;
  role: UserRole;
}

type ActorOrFail = Actor | ActionFailure;

async function requireActor(): Promise<ActorOrFail> {
  const session = await auth();
  if (!session?.user?.id) return fail("UNAUTHENTICATED");
  return {
    id: session.user.id,
    email: session.user.email ?? "",
    role: session.user.role,
  };
}

// ---------------------------------------------------------------------------
// Domain helpers (intra-transaction).
// ---------------------------------------------------------------------------

interface Diff {
  field: keyof Product;
  /** DB column name — what gets persisted in audit_log.field_changed. */
  column: string;
  oldValue: unknown;
  newValue: unknown;
}

/** Columns that count as "stock". Used to pick QUANTITY_UPDATED vs PRODUCT_UPDATED. */
const STOCK_COLUMNS = new Set<keyof Product>([
  "stockMainshop",
  "stockWebsite",
  "stockRetailer",
]);

/** Inline-editable quantity fields → their DB column name (audit field_changed). */
const QUANTITY_FIELD_TO_COLUMN: Record<QuantityField, string> = {
  stockMainshop: "stock_mainshop",
  stockWebsite: "stock_website",
  stockRetailer: "stock_retailer",
};

/** Map JS field name → DB column name used in audit_log.field_changed. */
const FIELD_TO_COLUMN: Partial<Record<keyof Product, string>> = {
  brand: "brand",
  category: "category",
  season: "season",
  productName: "product_name",
  glColor: "gl_color",
  savannaColor: "savanna_color",
  size: "size",
  price: "price",
  vendorCode: "vendor_code",
  glBarcode: "gl_barcode",
  glBarcode2: "gl_barcode_2",
  savannaBarcode: "savanna_barcode",
  stockMainshop: "stock_mainshop",
  stockWebsite: "stock_website",
  stockRetailer: "stock_retailer",
  sold: "sold",
  notes: "notes",
  isActive: "is_active",
};

function stringifyValue(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v ? "true" : "false";
  return String(v);
}

function isStockOnly(diffs: Diff[]): boolean {
  return diffs.length > 0 && diffs.every((d) => STOCK_COLUMNS.has(d.field));
}

function snapshotMeta(p: Product) {
  return {
    productName: p.productName,
    savannaBarcode: p.savannaBarcode,
    category: p.category,
  };
}

/**
 * Compute the diff between an existing row and a sanitized patch.
 * Only includes fields present in `patch` whose value differs.
 * For price (numeric → string in pg), compare normalized.
 */
function computeDiff(current: Product, patch: ProductInput): Diff[] {
  const diffs: Diff[] = [];
  for (const key of Object.keys(patch) as (keyof ProductInput)[]) {
    const column = FIELD_TO_COLUMN[key as keyof Product];
    if (!column) continue;

    const next = patch[key];
    const prev = current[key as keyof Product];

    // Normalize price: '1250.00' vs '1250' should match.
    if (key === "price") {
      const pn = next === null ? null : Number(next);
      const pp = prev === null ? null : Number(prev);
      if (pn !== pp) {
        diffs.push({ field: "price", column, oldValue: prev, newValue: next });
      }
      continue;
    }

    if (prev !== next) {
      diffs.push({ field: key as keyof Product, column, oldValue: prev, newValue: next });
    }
  }
  return diffs;
}

// ---------------------------------------------------------------------------
// Action: updateProductQuantity (inline edit)
// ---------------------------------------------------------------------------

export interface QuantityUpdateOk {
  id: string;
  field: QuantityField;
  newValue: number;
  newVersion: number;
}

export async function updateProductQuantity(input: {
  id: string;
  field: QuantityField;
  newValue: number;
  version: number;
}): Promise<ActionResult<QuantityUpdateOk>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "product:edit_quantity");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsed = updateQuantitySchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION_FAILED", zodToFieldErrors(parsed.error));
  const { id, field, newValue, version } = parsed.data;

  try {
    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(products)
        .where(eq(products.id, id))
        .for("update");

      if (!row) return { kind: "not_found" as const };
      if (row.version !== version) return { kind: "stale" as const };

      const oldValue = row[field] as number;
      if (oldValue === newValue) {
        return { kind: "noop" as const, newVersion: row.version, oldValue };
      }

      const newVersion = row.version + 1;
      await tx
        .update(products)
        .set({
          [field]: newValue,
          version: newVersion,
          updatedAt: new Date(),
          updatedBy: actor.id,
        })
        .where(eq(products.id, id));

      const correlationId = randomUUID();
      await logAudit(
        {
          userId: actor.id,
          userEmailSnapshot: actor.email,
          actionType: "QUANTITY_UPDATED",
          entityType: "product",
          entityId: id,
          fieldChanged: QUANTITY_FIELD_TO_COLUMN[field],
          oldValue: String(oldValue),
          newValue: String(newValue),
          metadata: snapshotMeta(row),
          correlationId,
        },
        tx,
      );

      return { kind: "ok" as const, newVersion };
    });

    if (result.kind === "not_found") return fail("NOT_FOUND");
    if (result.kind === "stale") return fail("STALE_VERSION");
    // No revalidatePath — the cell uses optimistic update + returned version.
    return { ok: true, data: { id, field, newValue, newVersion: result.newVersion } };
  } catch (err) {
    console.error("updateProductQuantity:", err);
    return fail("INTERNAL");
  }
}

// ---------------------------------------------------------------------------
// Action: updateProductSold (inline edit — ADMIN / EDITOR_FULL only)
// ---------------------------------------------------------------------------

export interface SoldUpdateOk {
  id: string;
  newValue: number;
  newVersion: number;
}

export async function updateProductSold(input: {
  id: string;
  newValue: number;
  version: number;
}): Promise<ActionResult<SoldUpdateOk>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "product:edit_sold");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsed = updateSoldSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION_FAILED", zodToFieldErrors(parsed.error));
  const { id, newValue, version } = parsed.data;

  try {
    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(products)
        .where(eq(products.id, id))
        .for("update");

      if (!row) return { kind: "not_found" as const };
      if (row.version !== version) return { kind: "stale" as const };
      if (row.sold === newValue) {
        return { kind: "noop" as const, newVersion: row.version };
      }

      const newVersion = row.version + 1;
      await tx
        .update(products)
        .set({
          sold: newValue,
          version: newVersion,
          updatedAt: new Date(),
          updatedBy: actor.id,
        })
        .where(eq(products.id, id));

      await logAudit(
        {
          userId: actor.id,
          userEmailSnapshot: actor.email,
          actionType: "QUANTITY_UPDATED",
          entityType: "product",
          entityId: id,
          fieldChanged: "sold",
          oldValue: String(row.sold),
          newValue: String(newValue),
          metadata: snapshotMeta(row),
          correlationId: randomUUID(),
        },
        tx,
      );

      return { kind: "ok" as const, newVersion };
    });

    if (result.kind === "not_found") return fail("NOT_FOUND");
    if (result.kind === "stale") return fail("STALE_VERSION");
    return { ok: true, data: { id, newValue, newVersion: result.newVersion } };
  } catch (err) {
    console.error("updateProductSold:", err);
    return fail("INTERNAL");
  }
}

// ---------------------------------------------------------------------------
// Action: updateProduct (full edit panel)
// ---------------------------------------------------------------------------

export interface ProductUpdateOk {
  id: string;
  newVersion: number;
  changedFields: number;
}

export async function updateProduct(input: {
  id: string;
  version: number;
  patch: unknown;
}): Promise<ActionResult<ProductUpdateOk>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "product:edit_full");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsedHead = z
    .object({ id: z.string().uuid(), version: z.number().int().min(1) })
    .safeParse({ id: input.id, version: input.version });
  if (!parsedHead.success) return fail("VALIDATION_FAILED");

  const parsedPatch = productInputSchema.safeParse(input.patch);
  if (!parsedPatch.success)
    return fail("VALIDATION_FAILED", zodToFieldErrors(parsedPatch.error));
  const fullPatch = parsedPatch.data;

  // updateProductSchema reused for shape parity; we already validated parts.
  if (!updateProductSchema.safeParse({ id: input.id, version: input.version, patch: fullPatch }).success) {
    return fail("VALIDATION_FAILED");
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(products)
        .where(eq(products.id, input.id))
        .for("update");

      if (!row) return { kind: "not_found" as const };
      if (row.version !== input.version) return { kind: "stale" as const };

      // Uniqueness check on savanna_barcode if it changed.
      if (
        fullPatch.savannaBarcode &&
        fullPatch.savannaBarcode !== row.savannaBarcode
      ) {
        const [conflict] = await tx
          .select({ id: products.id })
          .from(products)
          .where(
            and(
              eq(products.savannaBarcode, fullPatch.savannaBarcode),
              ne(products.id, input.id),
            ),
          )
          .limit(1);
        if (conflict) return { kind: "dup_barcode" as const };
      }

      const diffs = computeDiff(row, fullPatch);
      if (diffs.length === 0) {
        return { kind: "noop" as const, newVersion: row.version };
      }

      const newVersion = row.version + 1;
      const updatePatch: Record<string, unknown> = {
        version: newVersion,
        updatedAt: new Date(),
        updatedBy: actor.id,
      };
      for (const d of diffs) updatePatch[d.field as string] = d.newValue;

      await tx.update(products).set(updatePatch).where(eq(products.id, input.id));

      const correlationId = randomUUID();
      const actionType = isStockOnly(diffs) ? "QUANTITY_UPDATED" : "PRODUCT_UPDATED";
      const meta = snapshotMeta(row);

      for (const d of diffs) {
        await logAudit(
          {
            userId: actor.id,
            userEmailSnapshot: actor.email,
            actionType,
            entityType: "product",
            entityId: input.id,
            fieldChanged: d.column,
            oldValue: stringifyValue(d.oldValue),
            newValue: stringifyValue(d.newValue),
            metadata: meta,
            correlationId,
          },
          tx,
        );
      }

      return { kind: "ok" as const, newVersion, changed: diffs.length };
    });

    if (result.kind === "not_found") return fail("NOT_FOUND");
    if (result.kind === "stale") return fail("STALE_VERSION");
    if (result.kind === "dup_barcode")
      return fail("DUPLICATE_BARCODE", { savannaBarcode: messages.DUPLICATE_BARCODE });

    if (result.kind === "noop") {
      return {
        ok: true,
        data: { id: input.id, newVersion: result.newVersion, changedFields: 0 },
      };
    }

    revalidatePath("/inventory");
    return {
      ok: true,
      data: {
        id: input.id,
        newVersion: result.newVersion,
        changedFields: result.changed,
      },
    };
  } catch (err) {
    console.error("updateProduct:", err);
    return fail("INTERNAL");
  }
}

// ---------------------------------------------------------------------------
// Action: createProduct
// ---------------------------------------------------------------------------

export interface ProductCreateOk {
  id: string;
}

const DEFAULTS_FOR_CREATE_AUDIT = {
  brand: "SAVANNA",
  stockMainshop: 0,
  stockWebsite: 0,
  stockRetailer: 0,
  sold: 0,
} as const;

export async function createProduct(input: unknown): Promise<ActionResult<ProductCreateOk>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "product:create");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsed = productInputSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION_FAILED", zodToFieldErrors(parsed.error));
  const data = parsed.data;

  try {
    const result = await db.transaction(async (tx) => {
      // Pre-flight uniqueness check (DB partial unique catches it too, but
      // checking here gives a typed error code).
      if (data.savannaBarcode) {
        const [conflict] = await tx
          .select({ id: products.id })
          .from(products)
          .where(eq(products.savannaBarcode, data.savannaBarcode))
          .limit(1);
        if (conflict) return { kind: "dup_barcode" as const };
      }

      const [created] = await tx
        .insert(products)
        .values({
          brand: data.brand,
          category: data.category,
          productName: data.productName,
          size: data.size,
          season: data.season,
          glColor: data.glColor,
          savannaColor: data.savannaColor,
          price: data.price,
          vendorCode: data.vendorCode,
          glBarcode: data.glBarcode,
          glBarcode2: data.glBarcode2,
          savannaBarcode: data.savannaBarcode,
          stockMainshop: data.stockMainshop,
          stockWebsite: data.stockWebsite,
          stockRetailer: data.stockRetailer,
          notes: data.notes,
          createdBy: actor.id,
          updatedBy: actor.id,
        })
        .returning();

      const correlationId = randomUUID();
      const meta = snapshotMeta(created);

      // One audit entry per non-default field.
      for (const key of Object.keys(data) as (keyof ProductInput)[]) {
        const column = FIELD_TO_COLUMN[key as keyof Product];
        if (!column) continue;
        const value = data[key];
        // Skip nullish — the row was created without that value.
        if (value === null || value === undefined || value === "") continue;
        // Skip defaults explicitly listed.
        const def = (DEFAULTS_FOR_CREATE_AUDIT as Record<string, unknown>)[key];
        if (def !== undefined && def === value) continue;

        await logAudit(
          {
            userId: actor.id,
            userEmailSnapshot: actor.email,
            actionType: "PRODUCT_CREATED",
            entityType: "product",
            entityId: created.id,
            fieldChanged: column,
            oldValue: null,
            newValue: stringifyValue(value),
            metadata: meta,
            correlationId,
          },
          tx,
        );
      }

      return { kind: "ok" as const, id: created.id };
    });

    if (result.kind === "dup_barcode")
      return fail("DUPLICATE_BARCODE", { savannaBarcode: messages.DUPLICATE_BARCODE });

    revalidatePath("/inventory");
    return { ok: true, data: { id: result.id } };
  } catch (err) {
    console.error("createProduct:", err);
    return fail("INTERNAL");
  }
}

// ---------------------------------------------------------------------------
// Action: deactivateProduct / reactivateProduct (ADMIN only)
// ---------------------------------------------------------------------------

export async function deactivateProduct(input: unknown): Promise<ActionResult<{ id: string }>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "product:deactivate");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsed = deactivateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION_FAILED", zodToFieldErrors(parsed.error));
  const { id, version, reason } = parsed.data;

  try {
    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(products)
        .where(eq(products.id, id))
        .for("update");

      if (!row) return { kind: "not_found" as const };
      if (row.version !== version) return { kind: "stale" as const };
      if (!row.isActive) return { kind: "noop" as const };

      const now = new Date();
      const newVersion = row.version + 1;
      await tx
        .update(products)
        .set({
          isActive: false,
          deactivatedAt: now,
          deactivatedBy: actor.id,
          version: newVersion,
          updatedAt: now,
          updatedBy: actor.id,
        })
        .where(eq(products.id, id));

      const correlationId = randomUUID();
      await logAudit(
        {
          userId: actor.id,
          userEmailSnapshot: actor.email,
          actionType: "PRODUCT_DEACTIVATED",
          entityType: "product",
          entityId: id,
          fieldChanged: "is_active",
          oldValue: "true",
          newValue: "false",
          metadata: { ...snapshotMeta(row), reason: reason ?? null },
          correlationId,
        },
        tx,
      );

      return { kind: "ok" as const };
    });

    if (result.kind === "not_found") return fail("NOT_FOUND");
    if (result.kind === "stale") return fail("STALE_VERSION");

    revalidatePath("/inventory");
    return { ok: true, data: { id } };
  } catch (err) {
    console.error("deactivateProduct:", err);
    return fail("INTERNAL");
  }
}

export async function reactivateProduct(input: unknown): Promise<ActionResult<{ id: string }>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "product:deactivate");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsed = reactivateSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION_FAILED", zodToFieldErrors(parsed.error));
  const { id, version } = parsed.data;

  try {
    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(products)
        .where(eq(products.id, id))
        .for("update");

      if (!row) return { kind: "not_found" as const };
      if (row.version !== version) return { kind: "stale" as const };
      if (row.isActive) return { kind: "noop" as const };

      const now = new Date();
      const newVersion = row.version + 1;
      await tx
        .update(products)
        .set({
          isActive: true,
          deactivatedAt: null,
          deactivatedBy: null,
          version: newVersion,
          updatedAt: now,
          updatedBy: actor.id,
        })
        .where(eq(products.id, id));

      const correlationId = randomUUID();
      await logAudit(
        {
          userId: actor.id,
          userEmailSnapshot: actor.email,
          actionType: "PRODUCT_REACTIVATED",
          entityType: "product",
          entityId: id,
          fieldChanged: "is_active",
          oldValue: "false",
          newValue: "true",
          metadata: snapshotMeta(row),
          correlationId,
        },
        tx,
      );

      return { kind: "ok" as const };
    });

    if (result.kind === "not_found") return fail("NOT_FOUND");
    if (result.kind === "stale") return fail("STALE_VERSION");

    revalidatePath("/inventory");
    return { ok: true, data: { id } };
  } catch (err) {
    console.error("reactivateProduct:", err);
    return fail("INTERNAL");
  }
}

// ---------------------------------------------------------------------------
// Action: bulkUpdateQuantities
// ---------------------------------------------------------------------------

export interface BulkUpdateOk {
  affected: number;
  skipped: number;
}

export async function bulkUpdateQuantities(input: unknown): Promise<ActionResult<BulkUpdateOk>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "product:edit_quantity");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsed = bulkQuantitySchema.safeParse(input);
  if (!parsed.success) {
    if (parsed.error.issues.some((i) => i.path[0] === "ids" && i.code === "too_big")) {
      return fail("BULK_TOO_LARGE");
    }
    return fail("VALIDATION_FAILED", zodToFieldErrors(parsed.error));
  }
  const { ids, field, mode, value } = parsed.data;
  if (ids.length > 500) return fail("BULK_TOO_LARGE");

  const fieldColumn = QUANTITY_FIELD_TO_COLUMN[field];

  try {
    const out = await db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(products)
        .where(inArray(products.id, ids))
        .for("update");

      const correlationId = randomUUID();
      const bulkSize = rows.length;
      let affected = 0;
      let skipped = 0;

      for (const row of rows) {
        const current = row[field] as number;
        const next =
          mode === "set" ? value : Math.max(0, current + value); // clamp delta

        if (next === current) {
          skipped += 1;
          continue;
        }

        const newVersion = row.version + 1;
        await tx
          .update(products)
          .set({
            [field]: next,
            version: newVersion,
            updatedAt: new Date(),
            updatedBy: actor.id,
          })
          .where(eq(products.id, row.id));

        await logAudit(
          {
            userId: actor.id,
            userEmailSnapshot: actor.email,
            actionType: "QUANTITY_UPDATED",
            entityType: "product",
            entityId: row.id,
            fieldChanged: fieldColumn,
            oldValue: String(current),
            newValue: String(next),
            metadata: { ...snapshotMeta(row), bulk_size: bulkSize, bulk_mode: mode },
            correlationId,
          },
          tx,
        );

        affected += 1;
      }

      return { affected, skipped };
    });

    revalidatePath("/inventory");
    return { ok: true, data: out };
  } catch (err) {
    console.error("bulkUpdateQuantities:", err);
    return fail("INTERNAL");
  }
}

