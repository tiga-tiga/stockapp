import {
  and,
  desc,
  eq,
  gte,
  inArray,
  lte,
  ilike,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditLog,
  users,
  type AuditActionType,
  type AuditEntry,
  type UserRole,
} from "@/lib/db/schema";
import { VISIBLE_ACTIONS_FOR_ROLE } from "./constants";

export interface AuditFeedParams {
  search?: string;
  actionTypes?: AuditActionType[];
  userIds?: string[];
  dateFrom?: Date;
  dateTo?: Date;
  page: number;
  pageSize: number;
  viewerRole: UserRole;
  viewerId: string;
}

export interface AuditActor {
  id: string | null;
  name: string;
  email: string;
  isActive: boolean | null;
}

export interface AuditGroup {
  /** UUID of the correlation, or the row's own id when correlation_id is NULL. */
  groupKey: string;
  /** The action_type used to represent the whole group in the feed. */
  primaryAction: AuditActionType;
  actor: AuditActor;
  entity: {
    type: string;
    id: string | null;
    /** Snapshot name from metadata, or the email for user entities. */
    displayName: string | null;
    /** Snapshot barcode from metadata (products only). */
    savannaBarcode: string | null;
  };
  occurredAt: Date;
  /** All rows in this group, ordered by created_at ASC. */
  entries: AuditEntry[];
}

export interface AuditFeedResult {
  groups: AuditGroup[];
  total: number;
  hasMore: boolean;
}

// ---------------------------------------------------------------------------
// Role-based predicate. Server-authoritative.
// ---------------------------------------------------------------------------

function buildRoleConditions(role: UserRole, viewerId: string): SQL | undefined {
  switch (role) {
    case "ADMIN":
      // No restriction.
      return undefined;

    case "EDITOR_FULL":
      // All product/data-flow entries, plus only own LOGINs.
      return or(
        inArray(auditLog.actionType, [
          "PRODUCT_CREATED",
          "PRODUCT_UPDATED",
          "PRODUCT_DEACTIVATED",
          "PRODUCT_REACTIVATED",
          "PRODUCT_DELETED",
          "QUANTITY_UPDATED",
          "IMPORT",
          "EXPORT",
          "SALE_RECORDED",
          "SALE_VOIDED",
        ]),
        and(eq(auditLog.actionType, "LOGIN"), eq(auditLog.userId, viewerId)),
      );

    case "EDITOR_QUANTITY":
      // Their own actions only, restricted to the subset they can see.
      return and(
        eq(auditLog.userId, viewerId),
        inArray(auditLog.actionType, [
          "QUANTITY_UPDATED",
          "LOGIN",
          "IMPORT",
          "EXPORT",
          "SALE_RECORDED",
        ]),
      );

    case "VIEWER":
    default:
      // Will never reach here in practice — page returns 403 first.
      // Defensive: filter to nothing.
      return sql`1 = 0`;
  }
}

// ---------------------------------------------------------------------------
// Shared WHERE builder for grouping query + count query + role + filters.
// ---------------------------------------------------------------------------

function buildBaseConditions(p: AuditFeedParams): SQL[] {
  const conds: SQL[] = [];

  const role = buildRoleConditions(p.viewerRole, p.viewerId);
  if (role) conds.push(role);

  // Sanity: never let the requester widen the action set beyond their role.
  if (p.actionTypes && p.actionTypes.length > 0) {
    const allowed = new Set<AuditActionType>(VISIBLE_ACTIONS_FOR_ROLE[p.viewerRole]);
    const safe = p.actionTypes.filter((a) => allowed.has(a));
    if (safe.length > 0) {
      conds.push(inArray(auditLog.actionType, safe));
    } else {
      // User requested only types they can't see; return nothing.
      conds.push(sql`1 = 0`);
    }
  }

  if (p.userIds && p.userIds.length > 0 && p.viewerRole === "ADMIN") {
    conds.push(inArray(auditLog.userId, p.userIds));
  }

  if (p.dateFrom) conds.push(gte(auditLog.createdAt, p.dateFrom));
  if (p.dateTo) conds.push(lte(auditLog.createdAt, p.dateTo));

  if (p.search?.trim()) {
    const pattern = `%${p.search.trim()}%`;
    conds.push(
      or(
        sql`${auditLog.metadata}->>'productName' ILIKE ${pattern}`,
        sql`${auditLog.metadata}->>'savannaBarcode' ILIKE ${pattern}`,
        ilike(auditLog.userEmailSnapshot, pattern),
        ilike(auditLog.fieldChanged, pattern),
      )!,
    );
  }

  return conds;
}

// ---------------------------------------------------------------------------
// Main query — paginates on groups, not rows.
// ---------------------------------------------------------------------------

export async function listAuditEntries(
  params: AuditFeedParams,
): Promise<AuditFeedResult> {
  const conds = buildBaseConditions(params);
  const where = conds.length > 0 ? and(...conds) : undefined;

  const offset = (params.page - 1) * params.pageSize;
  const groupKeyExpr = sql<string>`coalesce(${auditLog.correlationId}, ${auditLog.id})`;
  const maxAtExpr = sql<Date>`max(${auditLog.createdAt})`;

  // Step 1: distinct group keys for this filtered set, ordered by latest member.
  const groupKeyRows = await db
    .select({
      groupKey: groupKeyExpr,
      maxAt: maxAtExpr,
    })
    .from(auditLog)
    .where(where)
    .groupBy(groupKeyExpr)
    .orderBy(sql`max(${auditLog.createdAt}) DESC`)
    .limit(params.pageSize + 1) // +1 lets us know hasMore without a count query
    .offset(offset);

  const hasMore = groupKeyRows.length > params.pageSize;
  const pageGroupKeys = groupKeyRows.slice(0, params.pageSize).map((r) => r.groupKey);

  // Step 2: total distinct groups for the filtered set.
  const [totalRow] = await db
    .select({
      total: sql<number>`count(DISTINCT coalesce(${auditLog.correlationId}, ${auditLog.id}))::int`,
    })
    .from(auditLog)
    .where(where);
  const total = totalRow?.total ?? 0;

  if (pageGroupKeys.length === 0) {
    return { groups: [], total, hasMore: false };
  }

  // Step 3: pull all rows for those groups, joined to users.
  // Re-apply role conditions defensively (no extra cost — same predicate).
  const rowsWhere = and(
    where,
    sql`coalesce(${auditLog.correlationId}, ${auditLog.id}) IN ${pageGroupKeys}`,
  );

  const raw = await db
    .select({
      // audit_log
      id: auditLog.id,
      userId: auditLog.userId,
      userEmailSnapshot: auditLog.userEmailSnapshot,
      actionType: auditLog.actionType,
      entityType: auditLog.entityType,
      entityId: auditLog.entityId,
      fieldChanged: auditLog.fieldChanged,
      oldValue: auditLog.oldValue,
      newValue: auditLog.newValue,
      metadata: auditLog.metadata,
      correlationId: auditLog.correlationId,
      createdAt: auditLog.createdAt,
      // users (joined, may be null if user was deleted)
      actorName: users.name,
      actorEmail: users.email,
      actorIsActive: users.isActive,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.userId))
    .where(rowsWhere)
    .orderBy(desc(auditLog.createdAt));

  // Step 4: assemble into groups, preserving the order from step 1.
  const groupsByKey = new Map<string, AuditGroup>();

  for (const row of raw) {
    const key = row.correlationId ?? row.id;

    const entry: AuditEntry = {
      id: row.id,
      userId: row.userId,
      userEmailSnapshot: row.userEmailSnapshot,
      actionType: row.actionType,
      entityType: row.entityType,
      entityId: row.entityId,
      fieldChanged: row.fieldChanged,
      oldValue: row.oldValue,
      newValue: row.newValue,
      metadata: row.metadata,
      correlationId: row.correlationId,
      createdAt: row.createdAt,
    };

    const existing = groupsByKey.get(key);
    if (existing) {
      existing.entries.push(entry);
      // The freshest row in a group decides occurredAt; raw is desc → first wins.
      if (entry.createdAt > existing.occurredAt) {
        existing.occurredAt = entry.createdAt;
      }
      continue;
    }

    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    const productName = typeof meta.productName === "string" ? meta.productName : null;
    const savannaBarcode =
      typeof meta.savannaBarcode === "string" ? meta.savannaBarcode : null;

    const displayName =
      productName ??
      (row.entityType === "user" ? row.userEmailSnapshot ?? null : null);

    groupsByKey.set(key, {
      groupKey: key,
      primaryAction: row.actionType,
      actor: {
        id: row.userId,
        name: row.actorName ?? row.userEmailSnapshot ?? "Unknown",
        email: row.actorEmail ?? row.userEmailSnapshot ?? "",
        isActive: row.actorIsActive,
      },
      entity: {
        type: row.entityType,
        id: row.entityId,
        displayName,
        savannaBarcode,
      },
      occurredAt: row.createdAt,
      entries: [entry],
    });
  }

  // Sort entries within each group oldest-first (so field 1 comes before field 2 for readability).
  for (const g of groupsByKey.values()) {
    g.entries.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  // Preserve the step-1 ordering.
  const groups = pageGroupKeys
    .map((k) => groupsByKey.get(k))
    .filter((g): g is AuditGroup => !!g);

  return { groups, total, hasMore };
}

// ---------------------------------------------------------------------------
// Users that have audit entries — populates the ADMIN-only user filter.
// ---------------------------------------------------------------------------

export interface AuditUserOption {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
}

export async function listAuditUsers(): Promise<AuditUserOption[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      isActive: users.isActive,
    })
    .from(users)
    .innerJoin(auditLog, eq(auditLog.userId, users.id))
    .groupBy(users.id, users.name, users.email, users.isActive)
    .orderBy(users.name);

  return rows;
}
