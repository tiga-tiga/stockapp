import { db } from "@/lib/db";
import { auditLog, type AuditActionType } from "@/lib/db/schema";
import type { PgTransaction } from "drizzle-orm/pg-core";

type Tx = Pick<typeof db, "insert">;

export interface LogAuditInput {
  userId: string | null;
  userEmailSnapshot?: string | null;
  actionType: AuditActionType;
  entityType: "user" | "product" | "system" | "sale";
  entityId?: string | null;
  fieldChanged?: string | null;
  oldValue?: string | null;
  newValue?: string | null;
  metadata?: Record<string, unknown> | null;
  /** Groups multiple rows from one user action. Generate once per action via crypto.randomUUID(). */
  correlationId?: string | null;
}

/**
 * Insert an audit log entry. Pass `tx` to enroll in an existing transaction.
 */
export async function logAudit(
  input: LogAuditInput,
  tx: Tx = db,
): Promise<void> {
  await tx.insert(auditLog).values({
    userId: input.userId,
    userEmailSnapshot: input.userEmailSnapshot ?? null,
    actionType: input.actionType,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    fieldChanged: input.fieldChanged ?? null,
    oldValue: input.oldValue ?? null,
    newValue: input.newValue ?? null,
    metadata: input.metadata ?? null,
    correlationId: input.correlationId ?? null,
  });
}

/**
 * Helper to log multiple field changes inside the same transaction.
 * Each changed field becomes one row.
 */
export async function logFieldChanges(
  base: Omit<LogAuditInput, "fieldChanged" | "oldValue" | "newValue">,
  changes: Array<{ field: string; oldValue: unknown; newValue: unknown }>,
  tx: Tx = db,
): Promise<void> {
  for (const change of changes) {
    await logAudit(
      {
        ...base,
        fieldChanged: change.field,
        oldValue: change.oldValue == null ? null : String(change.oldValue),
        newValue: change.newValue == null ? null : String(change.newValue),
      },
      tx,
    );
  }
}

export type AuditTransaction = PgTransaction<any, any, any>;
