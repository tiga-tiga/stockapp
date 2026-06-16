"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  auditLog,
  imports,
  importSnapshots,
  products,
  type UserRole,
} from "@/lib/db/schema";
import { auth } from "@/lib/auth";
import { batched } from "@/lib/db/batch";
import { assertCan, ForbiddenError } from "@/lib/auth/permissions";
import {
  parseExcel,
  type DetectedColumn,
  type ParseError,
  type ParseWarning,
} from "@/lib/excel/parse";
import { classifyParsedRows } from "@/lib/excel/classify";
import type { ParsedRow } from "@/lib/excel/schema";
import { executeRollback } from "@/lib/imports/rollback";

// ---------------------------------------------------------------------------
// Result shape — same discriminated union as Phase 3.
// ---------------------------------------------------------------------------

export type ImportErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "PENDING_EXISTS"
  | "FILE_TOO_LARGE"
  | "FILE_INVALID"
  | "NOT_FOUND"
  | "WRONG_STATUS"
  | "NO_VALID_ROWS"
  | "INTERNAL";

export type ImportResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: ImportErrorCode; message: string };

const messages: Record<ImportErrorCode, string> = {
  UNAUTHENTICATED: "Your session has expired. Please sign in again.",
  FORBIDDEN: "You don't have permission to do that.",
  PENDING_EXISTS: "Another import is already in progress.",
  FILE_TOO_LARGE: "File is too large (max 10 MB).",
  FILE_INVALID: "The file is not a valid Excel workbook.",
  NOT_FOUND: "Import not found.",
  WRONG_STATUS: "This import is no longer in the expected state.",
  NO_VALID_ROWS:
    "No valid rows found in file. Refusing to deactivate all inventory — check the file structure.",
  INTERNAL: "Something went wrong. Try again — if it persists, contact admin.",
};

function fail(
  code: ImportErrorCode,
  messageOverride?: string,
): { ok: false; code: ImportErrorCode; message: string } {
  return { ok: false, code, message: messageOverride ?? messages[code] };
}

interface Actor {
  id: string;
  email: string;
  role: UserRole;
}

async function requireActor(): Promise<Actor | ReturnType<typeof fail>> {
  const session = await auth();
  if (!session?.user?.id) return fail("UNAUTHENTICATED");
  return {
    id: session.user.id,
    email: session.user.email ?? "",
    role: session.user.role,
  };
}

// ---------------------------------------------------------------------------
// Stage 1 — upload the file. Stores bytes + previewSummary, returns the
// import id so the caller can navigate to the preview page.
// ---------------------------------------------------------------------------

const MAX_BYTES = 10 * 1024 * 1024;

export async function uploadImportFile(formData: FormData): Promise<void> {
  const actor = await requireActor();
  if ("code" in actor) {
    redirect(`/inventory/import?error=${actor.code}`);
  }

  try {
    assertCan(actor.role, "inventory:import");
  } catch (e) {
    if (e instanceof ForbiddenError) redirect("/inventory/import?error=FORBIDDEN");
    throw e;
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    redirect("/inventory/import?error=FILE_INVALID");
  }
  if (file.size > MAX_BYTES) {
    redirect("/inventory/import?error=FILE_TOO_LARGE");
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  // Parse + validate up front so we can store the preview summary.
  let parseResult;
  try {
    parseResult = await parseExcel(buffer);
  } catch {
    redirect("/inventory/import?error=FILE_INVALID");
  }

  const classification = await classifyParsedRows(parseResult.rows);

  // Build the summary blob that the preview page reads. We store both the
  // counts and the parsed rows themselves so confirm doesn't re-parse.
  const previewSummary: PreviewSummary = {
    rowsInFile: parseResult.rowCount,
    parsedRows: parseResult.rows,
    errors: parseResult.errors,
    warnings: parseResult.warnings,
    newProducts: classification.newProducts,
    updates: classification.updates,
    deactivations: classification.deactivations,
    unchangedCount: classification.unchangedCount,
    headerRowNumber: parseResult.headerRowNumber,
    detectedColumns: parseResult.detectedColumns,
    stockWarning: classification.stockWarning,
    options: { preserveStock: false },
  };

  let importId: string;
  try {
    const [created] = await db
      .insert(imports)
      .values({
        filename: file.name,
        uploadedBy: actor.id,
        status: "PENDING",
        rowsInFile: parseResult.rowCount,
        productsCreated: classification.newProducts.length,
        productsUpdated: classification.updates.length,
        productsDeactivated: classification.deactivations.length,
        productsUnchanged: classification.unchangedCount,
        errorsCount: parseResult.errors.length,
        sourceFile: buffer,
        previewSummary,
      })
      .returning({ id: imports.id });
    importId = created.id;
  } catch (err: unknown) {
    // 23505 = unique_violation → another PENDING import exists.
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code: string }).code === "23505"
    ) {
      redirect("/inventory/import?error=PENDING_EXISTS");
    }
    console.error("uploadImportFile:", err);
    redirect("/inventory/import?error=INTERNAL");
  }

  revalidatePath("/inventory/import");
  redirect(`/inventory/import/${importId}/preview`);
}

// ---------------------------------------------------------------------------
// Cancel a PENDING import (admin chose not to proceed).
// ---------------------------------------------------------------------------

export async function cancelImport(input: { id: string }): Promise<ImportResult<{ id: string }>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "inventory:import");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsed = z.object({ id: z.string().uuid() }).safeParse(input);
  if (!parsed.success) return fail("NOT_FOUND");

  const [row] = await db.select().from(imports).where(eq(imports.id, parsed.data.id));
  if (!row) return fail("NOT_FOUND");
  if (row.status !== "PENDING") return fail("WRONG_STATUS");

  await db.delete(imports).where(eq(imports.id, parsed.data.id));
  revalidatePath("/inventory/import");
  return { ok: true, data: { id: parsed.data.id } };
}

// ---------------------------------------------------------------------------
// Stage 3 — execute the import. Single transaction:
//   1. Snapshot every product (active + deactivated)
//   2. Upsert each valid row (ON CONFLICT savanna_barcode DO UPDATE)
//   3. Deactivate active products NOT in file
//   4. Update imports row → COMPLETED + stats
//   5. One IMPORT audit row
//   6. Prune snapshots beyond the 5 most recent COMPLETED imports
//
// Vercel timeout: the page that calls this action sets `maxDuration = 60`.
// ---------------------------------------------------------------------------

interface PreviewSummary {
  rowsInFile: number;
  parsedRows: Array<ParsedRow & { rowNumber: number }>;
  errors: ParseError[];
  warnings: ParseWarning[];
  newProducts: unknown[];
  updates: unknown[];
  deactivations: { productId: string; savannaBarcode: string; productName: string }[];
  unchangedCount: number;
  // Optional — added in the tolerant-header-matching fix; older imports may
  // not have these.
  headerRowNumber?: number | null;
  detectedColumns?: DetectedColumn[];
  /** Stock-zero warning math (Phase 5 stock-handling fix). */
  stockWarning?: {
    existingProductsWithStock: number;
    matchedRowsThatWouldZeroStock: number;
  };
  /**
   * Toggleable options recorded for this import. Persisted into the summary
   * at execute time so the rollback can reason about what the executor did.
   */
  options?: {
    /**
     * When true: a null/empty stock cell on an UPDATE row means "leave the
     * existing value untouched" (per-cell preserve). An explicit value
     * (including 0) still overwrites. New products always get 0 for null
     * stock. When false (default): null → 0, current behavior.
     */
    preserveStock: boolean;
  };
}

export interface ExecuteImportOk {
  importId: string;
  created: number;
  updated: number;
  deactivated: number;
  unchanged: number;
}

export async function executeImport(
  input: { id: string; preserveStock?: boolean },
): Promise<ImportResult<ExecuteImportOk>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "inventory:import");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsedId = z
    .object({ id: z.string().uuid(), preserveStock: z.boolean().optional() })
    .safeParse(input);
  if (!parsedId.success) return fail("NOT_FOUND");
  const importId = parsedId.data.id;
  const preserveStock = parsedId.data.preserveStock === true;

  try {
    const result = await db.transaction(async (tx) => {
      // Lock the import row + verify status.
      const [importRow] = await tx
        .select()
        .from(imports)
        .where(eq(imports.id, importId))
        .for("update");
      if (!importRow) return { kind: "not_found" as const };
      if (importRow.status !== "PENDING") return { kind: "wrong_status" as const };

      const summary = importRow.previewSummary as PreviewSummary | null;
      if (!summary?.parsedRows) {
        return { kind: "wrong_status" as const };
      }

      // Catastrophic-failure guard: refuse to deactivate everything because
      // the header row was misdetected. The UI shows the same warning at
      // preview time; this is the authoritative server-side check.
      if (summary.parsedRows.length === 0) {
        return { kind: "no_valid_rows" as const };
      }

      const startedAt = new Date();

      // --- Snapshot phase: every product in the DB into import_snapshots ---
      const allProducts = await tx
        .select()
        .from(products);

      if (allProducts.length > 0) {
        // 22 fields per snapshot row (every column from `products` plus
        // import_id). The batch helper keeps us under Postgres's 65,535
        // parameter cap with safety margin; default hardCap is 500.
        const SNAPSHOT_PARAMS_PER_ROW = 22;
        await batched(
          allProducts,
          SNAPSHOT_PARAMS_PER_ROW,
          async (slice) => {
            await tx.insert(importSnapshots).values(
              slice.map((p) => ({
                importId,
                productId: p.id,
                brand: p.brand,
                category: p.category,
                season: p.season,
                productName: p.productName,
                glColor: p.glColor,
                savannaColor: p.savannaColor,
                size: p.size,
                price: p.price,
                vendorCode: p.vendorCode,
                glBarcode: p.glBarcode,
                glBarcode2: p.glBarcode2,
                savannaBarcode: p.savannaBarcode,
                stockMainshop: p.stockMainshop,
                stockWebsite: p.stockWebsite,
                stockRetailer: p.stockRetailer,
                sold: p.sold,
                notes: p.notes,
                isActive: p.isActive,
                version: p.version,
              })),
            );
          },
          {
            onProgress: ({ batchIndex, totalBatches, chunkSize }) => {
              console.log(
                `[import ${importId}] snapshot batch ${batchIndex}/${totalBatches} (${chunkSize} rows)`,
              );
            },
          },
        );
      }

      // --- Upsert phase: ON CONFLICT (savanna_barcode) DO UPDATE -----------
      // The snapshot above already has every product loaded; build a stock
      // lookup map from it so we can preserve null cells without a 2nd query.
      const existingByBarcode = new Map<
        string,
        { stockMainshop: number; stockWebsite: number; stockRetailer: number; sold: number }
      >();
      for (const p of allProducts) {
        if (p.savannaBarcode) {
          existingByBarcode.set(p.savannaBarcode, {
            stockMainshop: p.stockMainshop,
            stockWebsite: p.stockWebsite,
            stockRetailer: p.stockRetailer,
            sold: p.sold,
          });
        }
      }

      /**
       * Resolve the *effective* stock value for a row:
       *   - explicit value (any number incl. 0) → use it
       *   - null:
       *       existing + preserveStock=ON → keep existing value
       *       existing + preserveStock=OFF → 0
       *       new product → 0
       */
      function effectiveStock(
        fileValue: number | null,
        field: "stockMainshop" | "stockWebsite" | "stockRetailer" | "sold",
        existing:
          | { stockMainshop: number; stockWebsite: number; stockRetailer: number; sold: number }
          | undefined,
      ): number {
        if (fileValue !== null) return fileValue;
        if (preserveStock && existing) return existing[field];
        return 0;
      }

      let created = 0;
      let updated = 0;
      const fileBarcodes: string[] = [];

      if (summary.parsedRows.length > 0) {
        const now = new Date();
        // 22 INSERT params per row (matches the .values() shape below). The
        // helper picks a chunk size that stays under Postgres's parameter
        // cap with safety margin; default hardCap is 500.
        const PRODUCTS_PARAMS_PER_ROW = 22;
        // Defense in depth: dedupe by savanna_barcode across the full row
        // set BEFORE chunking. Done up-front (not per-batch) because two
        // duplicates straddling a batch boundary would otherwise slip past
        // the per-batch check. Parser already rejects in-file duplicates;
        // if this dedupe ever removes anything that's a parser regression.
        const rowsToUpsert = dedupeBySavannaBarcode(
          summary.parsedRows,
          importId,
        );

        await batched(
          rowsToUpsert,
          PRODUCTS_PARAMS_PER_ROW,
          async (slice) => {
            await tx
              .insert(products)
              .values(
                slice.map((r) => {
                  const existing = existingByBarcode.get(r.savannaBarcode);
                  return {
                    brand: r.brand,
                    category: r.category,
                    season: r.season,
                    productName: r.productName,
                    glColor: r.glColor,
                    savannaColor: r.savannaColor,
                    size: r.size,
                    price: r.price,
                    vendorCode: r.vendorCode,
                    glBarcode: r.glBarcode,
                    glBarcode2: r.glBarcode2,
                    savannaBarcode: r.savannaBarcode,
                    stockMainshop: effectiveStock(r.stockMainshop, "stockMainshop", existing),
                    stockWebsite: effectiveStock(r.stockWebsite, "stockWebsite", existing),
                    stockRetailer: effectiveStock(r.stockRetailer, "stockRetailer", existing),
                    sold: effectiveStock(r.sold, "sold", existing),
                    notes: r.notes,
                    isActive: true,
                    createdBy: actor.id,
                    updatedBy: actor.id,
                    createdAt: now,
                    updatedAt: now,
                  };
                }),
              )
              .onConflictDoUpdate({
                target: products.savannaBarcode,
                // The unique index on savanna_barcode is PARTIAL — only rows
                // WHERE savanna_barcode IS NOT NULL are in it (see
                // lib/db/schema.ts → products_savanna_barcode_unique). For
                // Postgres to match this constraint in ON CONFLICT, the
                // targetWhere predicate must be textually identical to the
                // index's WHERE clause; otherwise we get 42P10.
                targetWhere: sql`${products.savannaBarcode} IS NOT NULL`,
                set: {
                  brand: sql`excluded.brand`,
                  category: sql`excluded.category`,
                  season: sql`excluded.season`,
                  productName: sql`excluded.product_name`,
                  glColor: sql`excluded.gl_color`,
                  savannaColor: sql`excluded.savanna_color`,
                  size: sql`excluded.size`,
                  price: sql`excluded.price`,
                  vendorCode: sql`excluded.vendor_code`,
                  glBarcode: sql`excluded.gl_barcode`,
                  glBarcode2: sql`excluded.gl_barcode_2`,
                  stockMainshop: sql`excluded.stock_mainshop`,
                  stockWebsite: sql`excluded.stock_website`,
                  stockRetailer: sql`excluded.stock_retailer`,
                  sold: sql`excluded.sold`,
                  notes: sql`excluded.notes`,
                  isActive: true,
                  deactivatedAt: null,
                  deactivatedBy: null,
                  version: sql`${products.version} + 1`,
                  updatedAt: now,
                  updatedBy: actor.id,
                },
              });

            for (const r of slice) {
              if (existingByBarcode.has(r.savannaBarcode)) updated++;
              else created++;
              fileBarcodes.push(r.savannaBarcode);
            }
          },
          {
            onProgress: ({ batchIndex, totalBatches, chunkSize }) => {
              console.log(
                `[import ${importId}] upsert batch ${batchIndex}/${totalBatches} (${chunkSize} rows)`,
              );
            },
          },
        );
      }

      // --- Deactivate phase ------------------------------------------------
      const idsToDeactivate = summary.deactivations.map((d) => d.productId);
      let deactivatedCount = 0;
      if (idsToDeactivate.length > 0) {
        const rows = await tx
          .update(products)
          .set({
            isActive: false,
            deactivatedAt: new Date(),
            deactivatedBy: actor.id,
            version: sql`${products.version} + 1`,
            updatedAt: new Date(),
            updatedBy: actor.id,
          })
          .where(
            and(
              inArray(products.id, idsToDeactivate),
              eq(products.isActive, true),
            ),
          )
          .returning({ id: products.id });
        deactivatedCount = rows.length;
      }

      // --- Mark the import COMPLETED --------------------------------------
      // Patch the stored preview_summary with the option the executor actually
      // applied so the history view / future rollback logic can read it back.
      const updatedSummary: PreviewSummary = {
        ...summary,
        options: { preserveStock },
      };
      const completedAt = new Date();
      await tx
        .update(imports)
        .set({
          status: "COMPLETED",
          startedAt,
          completedAt,
          productsCreated: created,
          productsUpdated: updated,
          productsDeactivated: deactivatedCount,
          productsUnchanged: summary.unchangedCount,
          rowsInFile: summary.rowsInFile,
          errorsCount: summary.errors.length,
          previewSummary: updatedSummary,
        })
        .where(eq(imports.id, importId));

      // --- One IMPORT audit row -------------------------------------------
      await tx.insert(auditLog).values({
        userId: actor.id,
        userEmailSnapshot: actor.email,
        actionType: "IMPORT",
        entityType: "system",
        entityId: importId,
        metadata: {
          filename: importRow.filename,
          rowCount: summary.rowsInFile,
          created,
          updated,
          deactivated: deactivatedCount,
          errors: summary.errors.length,
          importId,
          preserveStock,
        },
      });

      // --- Prune phase: keep snapshots only for the 5 most recent ---------
      const recent = await tx
        .select({ id: imports.id })
        .from(imports)
        .where(eq(imports.status, "COMPLETED"))
        .orderBy(desc(imports.completedAt))
        .limit(5);
      const keepIds = new Set(recent.map((r) => r.id));

      // Imports outside the keep-set whose snapshots/blob still exist:
      const candidates = await tx
        .select({ id: imports.id })
        .from(imports)
        .where(eq(imports.status, "COMPLETED"));
      const toPrune = candidates.map((r) => r.id).filter((id) => !keepIds.has(id));

      if (toPrune.length > 0) {
        await tx
          .delete(importSnapshots)
          .where(inArray(importSnapshots.importId, toPrune));
        await tx
          .update(imports)
          .set({ sourceFile: null })
          .where(inArray(imports.id, toPrune));
      }

      return {
        kind: "ok" as const,
        created,
        updated,
        deactivated: deactivatedCount,
        unchanged: summary.unchangedCount,
      };
    });

    if (result.kind === "not_found") return fail("NOT_FOUND");
    if (result.kind === "wrong_status") return fail("WRONG_STATUS");
    if (result.kind === "no_valid_rows") return fail("NO_VALID_ROWS");

    revalidatePath("/inventory");
    revalidatePath("/inventory/import");
    revalidatePath("/timeline");

    return {
      ok: true,
      data: {
        importId,
        created: result.created,
        updated: result.updated,
        deactivated: result.deactivated,
        unchanged: result.unchanged,
      },
    };
  } catch (err) {
    // (1) Extract structured fields from the error, capping each — postgres.js
    //     errors can carry the full SQL + every parameter in `.message`, which
    //     blows up the log and the DB row. Pluck `code`, truncated `message`,
    //     `detail`, `hint` ONLY. Never log `err.query` or `err.params`.
    const info = extractExecutorError(err);

    // Compact one-line log — readable even when megabytes of SQL would have
    // been emitted before. Includes pg-specific fields when present.
    console.error(
      `[executeImport ${importId}] FAILED code=${info.code} message="${info.message}"` +
        (info.constraint ? ` constraint=${info.constraint}` : "") +
        (info.column ? ` column=${info.column}` : "") +
        (info.table ? ` table=${info.table}` : "") +
        (info.detail ? ` detail="${info.detail}"` : "") +
        (info.hint ? ` hint="${info.hint}"` : ""),
    );

    // (2) Best-effort: mark the import FAILED. Read-modify-write the JSON in
    //     JS (avoids the original 42P18 untyped-parameter bug).
    try {
      const [current] = await db
        .select({ summary: imports.previewSummary })
        .from(imports)
        .where(eq(imports.id, importId))
        .limit(1);

      const currentSummary =
        current?.summary && typeof current.summary === "object" && !Array.isArray(current.summary)
          ? (current.summary as Record<string, unknown>)
          : {};

      const newSummary = {
        ...currentSummary,
        error: {
          code: info.code,
          message: info.message,
          detail: info.detail,
          hint: info.hint,
          constraint: info.constraint,
          table: info.table,
          column: info.column,
        },
        failed_at: new Date().toISOString(),
      };

      await db
        .update(imports)
        .set({
          status: "FAILED",
          previewSummary: newSummary,
        })
        .where(and(eq(imports.id, importId), eq(imports.status, "PENDING")));
    } catch (markErr) {
      console.error(
        `[executeImport ${importId}] Cleanup also failed:`,
        markErr instanceof Error ? markErr.message.slice(0, 200) : String(markErr).slice(0, 200),
      );
    }

    // (3) Surface the real error to the client. First line only for the toast.
    const firstLine = info.message.split("\n", 1)[0] ?? "Import failed.";
    return fail("INTERNAL", `Import failed: ${firstLine}`);
  }
}

/**
 * Last-occurrence-wins dedupe for an upsert batch. Returns a new array; the
 * input is not mutated. Emits a console.warn if it actually removed
 * anything — the parser should have caught in-file duplicates long before
 * this point.
 */
function dedupeBySavannaBarcode<T extends { savannaBarcode: string }>(
  slice: readonly T[],
  importId: string,
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  // Walk in reverse so the LAST occurrence of each barcode wins, then
  // unshift to preserve original ordering.
  for (let i = slice.length - 1; i >= 0; i--) {
    const bc = slice[i].savannaBarcode;
    if (seen.has(bc)) continue;
    seen.add(bc);
    out.unshift(slice[i]);
  }
  if (out.length !== slice.length) {
    console.warn(
      `[executeImport ${importId}] dedupe removed ${slice.length - out.length} duplicate barcode(s) from upsert batch — parser bug?`,
    );
  }
  return out;
}

interface ExecutorErrorInfo {
  code: string;
  message: string;
  detail?: string;
  hint?: string;
  constraint?: string;
  table?: string;
  column?: string;
}

const MAX_CAUSE_DEPTH = 5;
const FIELD_CAP = 300;

function capString(v: unknown): string | undefined {
  if (typeof v !== "string" || v.length === 0) return undefined;
  return v.length > FIELD_CAP ? v.slice(0, FIELD_CAP) + "... [truncated]" : v;
}

/**
 * Walk the error chain (`.cause`, up to MAX_CAUSE_DEPTH levels) looking for
 * an object with a Postgres-shaped SQLSTATE in `.code` (5 characters, e.g.
 * `23505`, `21000`, `22P02`). Drizzle wraps pg-driver errors in
 * `DrizzleQueryError` / `NeonDbError`, so reading the top-level `.code` only
 * gives back undefined; the real pg error lives one or two `.cause` hops deeper.
 *
 * Returns an info object with capped strings — never includes `.query` or
 * `.params`, which can contain megabytes of SQL on a bulk insert failure.
 *
 * Cycle-safe via a visited WeakSet.
 */
function extractExecutorError(err: unknown): ExecutorErrorInfo {
  const out: ExecutorErrorInfo = {
    code: "EXECUTOR_FAILED",
    message: "Import execution failed",
  };

  if (!err) return out;

  const seen = new WeakSet<object>();
  let current: unknown = err;

  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (!current || typeof current !== "object") break;
    if (seen.has(current as object)) break;
    seen.add(current as object);

    const e = current as {
      code?: unknown;
      message?: unknown;
      detail?: unknown;
      hint?: unknown;
      constraint?: unknown;
      table?: unknown;
      column?: unknown;
      cause?: unknown;
    };

    // SQLSTATE codes are exactly 5 chars (digits + uppercase letters).
    if (typeof e.code === "string" && e.code.length === 5) {
      const msg = capString(e.message);
      return {
        code: e.code,
        message: msg ?? "Unknown postgres error",
        detail: capString(e.detail),
        hint: capString(e.hint),
        constraint: typeof e.constraint === "string" ? e.constraint : undefined,
        table: typeof e.table === "string" ? e.table : undefined,
        column: typeof e.column === "string" ? e.column : undefined,
      };
    }

    current = e.cause;
  }

  // No pg-shaped error found — fall back to the outermost message.
  const top = err as { message?: unknown };
  out.message =
    capString(top?.message) ?? capString(String(err)) ?? out.message;
  return out;
}

// ---------------------------------------------------------------------------
// Rollback
// ---------------------------------------------------------------------------

export interface RollbackOk {
  productsRestored: number;
  productsDeactivated: number;
  fieldsSkipped: number;
}

export async function rollbackImport(
  input: { id: string },
): Promise<ImportResult<RollbackOk>> {
  const actor = await requireActor();
  if ("code" in actor) return actor;

  try {
    assertCan(actor.role, "inventory:rollback");
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("FORBIDDEN");
    throw e;
  }

  const parsedId = z.object({ id: z.string().uuid() }).safeParse(input);
  if (!parsedId.success) return fail("NOT_FOUND");

  try {
    const out = await executeRollback(parsedId.data.id, {
      id: actor.id,
      email: actor.email,
    });
    revalidatePath("/inventory");
    revalidatePath("/inventory/import");
    revalidatePath("/inventory/import/history");
    revalidatePath("/timeline");
    return { ok: true, data: out };
  } catch (err) {
    console.error("rollbackImport:", err);
    return fail("INTERNAL");
  }
}

// (exportInventoryToExcel lives in ./export-action.ts — "use server" modules
// cannot re-export, so callers import it directly.)
