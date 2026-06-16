import { and, desc, eq, gt, isNotNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLog, imports, importSnapshots, users } from "@/lib/db/schema";

/** Recent imports for the upload landing page + history page. */
export async function listImports(limit = 50) {
  const rows = await db
    .select({
      id: imports.id,
      filename: imports.filename,
      status: imports.status,
      rowsInFile: imports.rowsInFile,
      productsCreated: imports.productsCreated,
      productsUpdated: imports.productsUpdated,
      productsDeactivated: imports.productsDeactivated,
      errorsCount: imports.errorsCount,
      startedAt: imports.startedAt,
      completedAt: imports.completedAt,
      rolledBackAt: imports.rolledBackAt,
      createdAt: imports.createdAt,
      uploaderName: users.name,
      uploaderEmail: users.email,
    })
    .from(imports)
    .leftJoin(users, eq(users.id, imports.uploadedBy))
    .orderBy(desc(imports.createdAt))
    .limit(limit);
  return rows;
}

export type ImportSummary = Awaited<ReturnType<typeof listImports>>[number];

/** Returns the import + uploader, or null. */
export async function getImport(id: string) {
  const [row] = await db
    .select({
      imports: imports,
      uploaderName: users.name,
      uploaderEmail: users.email,
    })
    .from(imports)
    .leftJoin(users, eq(users.id, imports.uploadedBy))
    .where(eq(imports.id, id))
    .limit(1);
  return row ?? null;
}

/** Set of import IDs whose snapshots still exist (rollback button enabled). */
export async function importsWithSnapshots(): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ importId: importSnapshots.importId })
    .from(importSnapshots);
  return new Set(rows.map((r) => r.importId));
}

/** Is there a PENDING import currently? Used to gate the upload form. */
export async function getPendingImport() {
  const [row] = await db
    .select({
      id: imports.id,
      filename: imports.filename,
      createdAt: imports.createdAt,
      uploaderName: users.name,
      uploaderEmail: users.email,
    })
    .from(imports)
    .leftJoin(users, eq(users.id, imports.uploadedBy))
    .where(eq(imports.status, "PENDING"))
    .limit(1);
  return row ?? null;
}

/**
 * Quick stat: how many manual product edits have happened since `since`.
 * Used by the rollback dialog preview.
 */
export async function countManualEditsSince(since: Date) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityType, "product"),
        gt(auditLog.createdAt, since),
        isNotNull(auditLog.fieldChanged),
      ),
    );
  return row?.n ?? 0;
}
