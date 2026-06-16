import type { AuditActionType, UserRole } from "@/lib/db/schema";

/**
 * Action types visible per role. The query layer enforces these in the
 * WHERE clause (lib/audit/queries.ts → buildRoleConditions). The UI uses the
 * same list to populate the Action filter dropdown.
 */
export const VISIBLE_ACTIONS_FOR_ROLE: Record<UserRole, readonly AuditActionType[]> = {
  ADMIN: [
    "USER_CREATED",
    "USER_UPDATED",
    "USER_DELETED",
    "LOGIN",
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
  ],
  EDITOR_FULL: [
    "PRODUCT_CREATED",
    "PRODUCT_UPDATED",
    "PRODUCT_DEACTIVATED",
    "PRODUCT_REACTIVATED",
    "PRODUCT_DELETED",
    "QUANTITY_UPDATED",
    "LOGIN", // own only — enforced by user_id filter at query time
    "IMPORT",
    "EXPORT",
    "SALE_RECORDED",
    "SALE_VOIDED",
  ],
  EDITOR_QUANTITY: [
    "QUANTITY_UPDATED",
    "LOGIN",
    "IMPORT",
    "EXPORT",
    "SALE_RECORDED",
  ],
  VIEWER: [],
};

export const ACTION_LABELS: Record<AuditActionType, string> = {
  USER_CREATED: "Created user",
  USER_UPDATED: "Updated user",
  USER_DELETED: "Disabled user",
  LOGIN: "Signed in",
  PRODUCT_CREATED: "Created product",
  PRODUCT_UPDATED: "Updated product",
  PRODUCT_DEACTIVATED: "Deactivated product",
  PRODUCT_REACTIVATED: "Reactivated product",
  PRODUCT_DELETED: "Deleted product",
  QUANTITY_UPDATED: "Updated quantity",
  IMPORT: "Imported data",
  EXPORT: "Exported data",
  SALE_RECORDED: "Recorded sale",
  SALE_VOIDED: "Voided sale",
};

/** Visual tone for each action (small dot or badge). */
export const ACTION_TONE: Record<AuditActionType, "green" | "blue" | "amber" | "purple" | "gray" | "outline"> = {
  QUANTITY_UPDATED: "green",
  PRODUCT_UPDATED: "blue",
  PRODUCT_CREATED: "outline",
  PRODUCT_DEACTIVATED: "amber",
  PRODUCT_REACTIVATED: "green",
  PRODUCT_DELETED: "amber",
  USER_CREATED: "purple",
  USER_UPDATED: "purple",
  USER_DELETED: "purple",
  LOGIN: "gray",
  IMPORT: "green",
  EXPORT: "gray",
  SALE_RECORDED: "green",
  SALE_VOIDED: "amber",
};

export const DATE_RANGE_PRESETS = ["today", "7d", "30d", "month", "custom"] as const;
export type DateRangePreset = (typeof DATE_RANGE_PRESETS)[number];
