import {
  pgTable,
  pgEnum,
  uuid,
  text,
  boolean,
  timestamp,
  jsonb,
  integer,
  numeric,
  index,
  uniqueIndex,
  customType,
  check,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

/**
 * Postgres bytea ↔ Node Buffer. Used for imports.source_file (the uploaded
 * .xlsx, capped at 10 MB per Phase 5 upload limit).
 */
export const bytea = customType<{ data: Buffer; default: false }>({
  dataType() {
    return "bytea";
  },
});

export const userRoleEnum = pgEnum("user_role", [
  "ADMIN",
  "EDITOR_FULL",
  "EDITOR_QUANTITY",
  "VIEWER",
]);

export const auditActionEnum = pgEnum("audit_action_type", [
  "USER_CREATED",
  "USER_UPDATED",
  "USER_DELETED",
  "LOGIN",
  "PRODUCT_CREATED",
  "PRODUCT_UPDATED",
  "PRODUCT_DELETED",
  "PRODUCT_DEACTIVATED",
  "PRODUCT_REACTIVATED",
  "QUANTITY_UPDATED",
  "IMPORT",
  "EXPORT",
  // Phase 7: sales.
  "SALE_RECORDED",
  "SALE_VOIDED",
]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  role: userRoleEnum("role").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    userEmailSnapshot: text("user_email_snapshot"),
    actionType: auditActionEnum("action_type").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    fieldChanged: text("field_changed"),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    metadata: jsonb("metadata"),
    // Groups multiple audit rows that arose from a single user action
    // (e.g. one product save that changed 3 fields → 3 rows, same correlation_id).
    correlationId: uuid("correlation_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    createdAtIdx: index("audit_log_created_at_idx").on(
      sql`${table.createdAt} DESC`,
    ),
    userIdIdx: index("audit_log_user_id_idx").on(table.userId),
    correlationIdx: index("audit_log_correlation_id_idx").on(table.correlationId),
  }),
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    // Identity
    brand: text("brand").notNull().default("SAVANNA"),
    category: text("category").notNull(),
    season: text("season"),
    productName: text("product_name").notNull(),

    // Variant
    glColor: text("gl_color"),
    savannaColor: text("savanna_color"),
    size: text("size"),

    // Pricing — numeric returns as string from pg; cast in queries when needed.
    price: numeric("price", { precision: 10, scale: 2 }),

    // Codes
    vendorCode: text("vendor_code"),
    glBarcode: text("gl_barcode"),
    glBarcode2: text("gl_barcode_2"),
    savannaBarcode: text("savanna_barcode"),

    // Stock
    stockMainshop: integer("stock_mainshop").notNull().default(0),
    stockWebsite: integer("stock_website").notNull().default(0),
    stockRetailer: integer("stock_retailer").notNull().default(0),
    sold: integer("sold").notNull().default(0),

    notes: text("notes"),

    // Optimistic concurrency token. Bumped on every successful update.
    version: integer("version").notNull().default(1),

    isActive: boolean("is_active").notNull().default(true),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    deactivatedBy: uuid("deactivated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedBy: uuid("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
  },
  (table) => ({
    // Partial unique on savanna_barcode (NULLs allowed multiple times).
    savannaBarcodeUnique: uniqueIndex("products_savanna_barcode_unique")
      .on(table.savannaBarcode)
      .where(sql`${table.savannaBarcode} IS NOT NULL`),

    // Code lookup indexes (prefix LIKE / equality).
    glBarcodeIdx: index("products_gl_barcode_idx").on(table.glBarcode),
    glBarcode2Idx: index("products_gl_barcode_2_idx").on(table.glBarcode2),
    vendorCodeIdx: index("products_vendor_code_idx").on(table.vendorCode),

    // Filter / facet indexes.
    categoryIdx: index("products_category_idx").on(table.category),
    seasonIdx: index("products_season_idx").on(table.season),
    savannaColorIdx: index("products_savanna_color_idx").on(table.savannaColor),
    isActiveIdx: index("products_is_active_idx").on(table.isActive),

    // Trigram GIN for fuzzy name search. Requires pg_trgm extension —
    // scripts/migrate.ts creates it before applying migrations.
    productNameTrgmIdx: index("products_product_name_trgm_idx").using(
      "gin",
      sql`${table.productName} gin_trgm_ops`,
    ),
  }),
);

export const productsRelations = relations(products, ({ one }) => ({
  createdByUser: one(users, {
    fields: [products.createdBy],
    references: [users.id],
    relationName: "products_created_by",
  }),
  updatedByUser: one(users, {
    fields: [products.updatedBy],
    references: [users.id],
    relationName: "products_updated_by",
  }),
}));

// ---------------------------------------------------------------------------
// Phase 5: imports + import_snapshots
// ---------------------------------------------------------------------------

export const importStatusEnum = pgEnum("import_status", [
  "PENDING",
  "COMPLETED",
  "ROLLED_BACK",
  "FAILED",
]);

export const imports = pgTable(
  "imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    filename: text("filename").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, {
      onDelete: "set null",
    }),
    status: importStatusEnum("status").notNull().default("PENDING"),

    rowsInFile: integer("rows_in_file"),
    productsCreated: integer("products_created"),
    productsUpdated: integer("products_updated"),
    productsDeactivated: integer("products_deactivated"),
    productsUnchanged: integer("products_unchanged"),
    errorsCount: integer("errors_count"),

    // Raw uploaded bytes. Cleared by the prune step when the snapshot is GC'd.
    sourceFile: bytea("source_file"),
    /**
     * Validation summary + parsed-and-validated rows ready to apply.
     * Shape: { stats, errors[], warnings[], newProducts[], updates[], deactivations[] }.
     * Populated at upload (preview); kept after execute for the history page.
     */
    previewSummary: jsonb("preview_summary"),

    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    rolledBackAt: timestamp("rolled_back_at", { withTimezone: true }),
    rolledBackBy: uuid("rolled_back_by").references(() => users.id, {
      onDelete: "set null",
    }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    // At most one PENDING import in the whole table at any given time.
    // The constant `(1)` makes every PENDING row hash to the same key.
    onePendingAtATime: uniqueIndex("imports_one_pending_at_a_time")
      .on(sql`(1)`)
      .where(sql`${table.status} = 'PENDING'`),
    statusIdx: index("imports_status_idx").on(table.status),
    createdAtIdx: index("imports_created_at_idx").on(
      sql`${table.createdAt} DESC`,
    ),
  }),
);

export const importSnapshots = pgTable(
  "import_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    importId: uuid("import_id")
      .notNull()
      .references(() => imports.id, { onDelete: "cascade" }),
    productId: uuid("product_id").notNull(),

    // Full pre-import snapshot of the product row. No FK to products — if a
    // product gets removed later the snapshot still describes what was there.
    brand: text("brand").notNull(),
    category: text("category").notNull(),
    season: text("season"),
    productName: text("product_name").notNull(),
    glColor: text("gl_color"),
    savannaColor: text("savanna_color"),
    size: text("size"),
    price: numeric("price", { precision: 10, scale: 2 }),
    vendorCode: text("vendor_code"),
    glBarcode: text("gl_barcode"),
    glBarcode2: text("gl_barcode_2"),
    savannaBarcode: text("savanna_barcode"),
    stockMainshop: integer("stock_mainshop").notNull(),
    stockWebsite: integer("stock_website").notNull().default(0),
    stockRetailer: integer("stock_retailer").notNull(),
    sold: integer("sold").notNull(),
    notes: text("notes"),
    isActive: boolean("is_active").notNull(),
    version: integer("version").notNull(),

    snapshotTakenAt: timestamp("snapshot_taken_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    importIdIdx: index("import_snapshots_import_id_idx").on(table.importId),
    productIdIdx: index("import_snapshots_product_id_idx").on(table.productId),
  }),
);

export const importsRelations = relations(imports, ({ one, many }) => ({
  uploader: one(users, {
    fields: [imports.uploadedBy],
    references: [users.id],
    relationName: "imports_uploaded_by",
  }),
  rolledBackByUser: one(users, {
    fields: [imports.rolledBackBy],
    references: [users.id],
    relationName: "imports_rolled_back_by",
  }),
  snapshots: many(importSnapshots),
}));

export const importSnapshotsRelations = relations(importSnapshots, ({ one }) => ({
  import: one(imports, {
    fields: [importSnapshots.importId],
    references: [imports.id],
  }),
}));

// ---------------------------------------------------------------------------
// Phase 7: sales
// ---------------------------------------------------------------------------

/** Which stock column a sale drew down. Mirrors the inventory shop keys. */
export const SALE_STOCK_SOURCES = ["mainshop", "website", "retailer"] as const;
export type SaleStockSource = (typeof SALE_STOCK_SOURCES)[number];

export const sales = pgTable(
  "sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    // Product reference + a snapshot of the product at sale time, so historical
    // sales stay readable even if the product is later edited or soft-deleted.
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    productNameSnapshot: text("product_name_snapshot").notNull(),
    savannaBarcodeSnapshot: text("savanna_barcode_snapshot"),
    categorySnapshot: text("category_snapshot"),
    sizeSnapshot: text("size_snapshot"),
    savannaColorSnapshot: text("savanna_color_snapshot"),

    // Sale details. total_amount is a STORED generated column (qty * unit_price).
    quantity: integer("quantity").notNull(),
    unitPrice: numeric("unit_price", { precision: 10, scale: 2 }).notNull(),
    totalAmount: numeric("total_amount", { precision: 12, scale: 2 })
      .generatedAlwaysAs(sql`quantity * unit_price`)
      .notNull(),
    stockSource: text("stock_source").notNull(),

    customerName: text("customer_name"),
    notes: text("notes"),

    // When + who.
    soldAt: timestamp("sold_at", { withTimezone: true }).notNull(),
    soldBy: uuid("sold_by").references(() => users.id, { onDelete: "set null" }),

    // Void state — ADMIN can void; the row is kept for history.
    isVoided: boolean("is_voided").notNull().default(false),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id, {
      onDelete: "set null",
    }),
    voidReason: text("void_reason"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    quantityPositive: check("sales_quantity_positive", sql`${table.quantity} > 0`),
    unitPriceNonNeg: check("sales_unit_price_non_negative", sql`${table.unitPrice} >= 0`),
    stockSourceValid: check(
      "sales_stock_source_valid",
      sql`${table.stockSource} IN ('mainshop','website','retailer')`,
    ),
    productIdIdx: index("sales_product_id_idx").on(table.productId),
    soldAtIdx: index("sales_sold_at_idx").on(sql`${table.soldAt} DESC`),
    soldByIdx: index("sales_sold_by_idx").on(table.soldBy),
    isVoidedIdx: index("sales_is_voided_idx").on(table.isVoided),
    // Composite for the common dashboard query: non-voided sales in a range.
    soldAtActiveIdx: index("sales_sold_at_active_idx")
      .on(sql`${table.soldAt} DESC`)
      .where(sql`${table.isVoided} = false`),
  }),
);

export const salesRelations = relations(sales, ({ one }) => ({
  product: one(products, {
    fields: [sales.productId],
    references: [products.id],
  }),
  soldByUser: one(users, {
    fields: [sales.soldBy],
    references: [users.id],
    relationName: "sales_sold_by",
  }),
  voidedByUser: one(users, {
    fields: [sales.voidedBy],
    references: [users.id],
    relationName: "sales_voided_by",
  }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  auditEntries: many(auditLog),
}));

export const auditLogRelations = relations(auditLog, ({ one }) => ({
  user: one(users, {
    fields: [auditLog.userId],
    references: [users.id],
  }),
}));

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type AuditEntry = typeof auditLog.$inferSelect;
export type NewAuditEntry = typeof auditLog.$inferInsert;
export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type ImportRow = typeof imports.$inferSelect;
export type NewImportRow = typeof imports.$inferInsert;
export type ImportSnapshot = typeof importSnapshots.$inferSelect;
export type NewImportSnapshot = typeof importSnapshots.$inferInsert;
export type Sale = typeof sales.$inferSelect;
export type NewSale = typeof sales.$inferInsert;
export type UserRole = (typeof userRoleEnum.enumValues)[number];
export type AuditActionType = (typeof auditActionEnum.enumValues)[number];
export type ImportStatus = (typeof importStatusEnum.enumValues)[number];
