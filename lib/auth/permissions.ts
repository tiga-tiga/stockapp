import type { UserRole } from "@/lib/db/schema";

export type Permission =
  | "product:read"
  | "product:edit_quantity"
  | "product:edit_full"
  | "product:edit_sold"
  | "product:create"
  | "product:deactivate"
  // Phase 7: sales.
  | "sale:record"
  | "sale:void"
  | "sale:read"
  // Audit log read tiers. Higher tiers include lower ones in the permission
  // matrix; the timeline query layer still applies an explicit role filter
  // (see lib/audit/queries.ts → buildRoleConditions).
  | "audit:read_own"
  | "audit:read_product"
  | "audit:read_all"
  // Permission to download the timeline as CSV.
  | "audit:export"
  // Phase 5: inventory import / export / rollback.
  | "inventory:export"
  | "inventory:import"
  | "inventory:rollback"
  | "inventory:import_history";

const matrix: Record<UserRole, Set<Permission>> = {
  ADMIN: new Set<Permission>([
    "product:read",
    "product:edit_quantity",
    "product:edit_full",
    "product:edit_sold",
    "product:create",
    "product:deactivate",
    "sale:record",
    "sale:void",
    "sale:read",
    "audit:read_own",
    "audit:read_product",
    "audit:read_all",
    "audit:export",
    "inventory:export",
    "inventory:import",
    "inventory:rollback",
    "inventory:import_history",
  ]),
  EDITOR_FULL: new Set<Permission>([
    "product:read",
    "product:edit_quantity",
    "product:edit_full",
    "product:edit_sold",
    "product:create",
    "sale:record",
    "sale:read",
    "audit:read_own",
    "audit:read_product",
    "audit:export",
    "inventory:export",
    "inventory:import",
    "inventory:import_history",
    // NOTE: inventory:rollback stays ADMIN-only — rollback is destructive
    // and intentionally requires the highest privilege.
  ]),
  EDITOR_QUANTITY: new Set<Permission>([
    "product:read",
    "product:edit_quantity",
    "sale:record",
    "sale:read",
    "audit:read_own",
    "inventory:export",
  ]),
  VIEWER: new Set<Permission>(["product:read", "sale:read", "inventory:export"]),
};

export function can(role: UserRole, permission: Permission): boolean {
  return matrix[role].has(permission);
}

/**
 * Server-side guard. Throws a `ForbiddenError` if the role lacks the permission.
 * Server actions catch this and map it to a typed `FORBIDDEN` result.
 */
export class ForbiddenError extends Error {
  constructor(public permission: Permission) {
    super(`Forbidden: ${permission}`);
    this.name = "ForbiddenError";
  }
}

export function assertCan(role: UserRole, permission: Permission): void {
  if (!can(role, permission)) throw new ForbiddenError(permission);
}
