import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/lib/db";
import { sales, users, type SaleStockSource, type UserRole } from "@/lib/db/schema";
import type { SaleSortableColumn, SortDir } from "./constants";

export interface SalesListParams {
  search?: string;
  sources?: SaleStockSource[];
  staff?: string[];
  dateFrom?: Date;
  dateTo?: Date;
  showVoided?: boolean;
  sortBy?: SaleSortableColumn;
  sortDir?: SortDir;
  page: number;
  pageSize: number;
}

export interface SaleRow {
  id: string;
  soldAt: Date;
  productId: string;
  productName: string;
  size: string | null;
  color: string | null;
  savannaBarcode: string | null;
  quantity: number;
  unitPrice: string;
  totalAmount: string;
  stockSource: SaleStockSource;
  customerName: string | null;
  notes: string | null;
  soldById: string | null;
  soldByName: string | null;
  isVoided: boolean;
  voidedAt: Date | null;
  voidReason: string | null;
}

export interface SalesListResult {
  rows: SaleRow[];
  total: number;
  /** Sum of NON-voided sales matching the filters (excludes voided always). */
  totalAmount: number;
}

const sortColumnMap = {
  soldAt: sales.soldAt,
  totalAmount: sales.totalAmount,
  quantity: sales.quantity,
} as const satisfies Record<SaleSortableColumn, unknown>;

function buildConditions(p: SalesListParams): SQL[] {
  const conds: SQL[] = [];

  if (!p.showVoided) conds.push(eq(sales.isVoided, false));

  if (p.sources && p.sources.length > 0) {
    conds.push(inArray(sales.stockSource, p.sources));
  }
  if (p.staff && p.staff.length > 0) {
    conds.push(inArray(sales.soldBy, p.staff));
  }
  if (p.dateFrom) conds.push(gte(sales.soldAt, p.dateFrom));
  if (p.dateTo) conds.push(lte(sales.soldAt, p.dateTo));

  const q = p.search?.trim();
  if (q) {
    const pattern = `%${q}%`;
    conds.push(
      or(
        ilike(sales.productNameSnapshot, pattern),
        ilike(sales.savannaBarcodeSnapshot, pattern),
        ilike(sales.customerName, pattern),
        ilike(users.name, pattern),
        ilike(users.email, pattern),
      )!,
    );
  }

  return conds;
}

export async function listSales(params: SalesListParams): Promise<SalesListResult> {
  const conds = buildConditions(params);
  const where = conds.length > 0 ? and(...conds) : undefined;

  const sortCol = sortColumnMap[params.sortBy ?? "soldAt"];
  const dir = params.sortDir ?? "desc";
  const orderBy: SQL[] = [
    dir === "asc" ? asc(sortCol) : desc(sortCol),
    desc(sales.id), // stable tiebreaker
  ];

  const offset = (params.page - 1) * params.pageSize;

  // Non-voided amount conditions: same filters but force is_voided = false.
  const amountConds = buildConditions({ ...params, showVoided: false });
  const amountWhere = amountConds.length > 0 ? and(...amountConds) : undefined;

  const [rows, [{ total }], [{ amount }]] = await Promise.all([
    db
      .select({
        id: sales.id,
        soldAt: sales.soldAt,
        productId: sales.productId,
        productName: sales.productNameSnapshot,
        size: sales.sizeSnapshot,
        color: sales.savannaColorSnapshot,
        savannaBarcode: sales.savannaBarcodeSnapshot,
        quantity: sales.quantity,
        unitPrice: sales.unitPrice,
        totalAmount: sales.totalAmount,
        stockSource: sales.stockSource,
        customerName: sales.customerName,
        notes: sales.notes,
        soldById: sales.soldBy,
        soldByName: users.name,
        isVoided: sales.isVoided,
        voidedAt: sales.voidedAt,
        voidReason: sales.voidReason,
      })
      .from(sales)
      .leftJoin(users, eq(users.id, sales.soldBy))
      .where(where)
      .orderBy(...orderBy)
      .limit(params.pageSize)
      .offset(offset),

    db
      .select({ total: sql<number>`count(*)::int` })
      .from(sales)
      .leftJoin(users, eq(users.id, sales.soldBy))
      .where(where),

    db
      .select({
        amount: sql<number>`coalesce(sum(${sales.totalAmount}), 0)::float8`,
      })
      .from(sales)
      .leftJoin(users, eq(users.id, sales.soldBy))
      .where(amountWhere),
  ]);

  return {
    rows: rows as SaleRow[],
    total,
    totalAmount: amount ?? 0,
  };
}

/** Staff who have recorded at least one sale — populates the Staff filter. */
export interface SaleStaffOption {
  id: string;
  name: string;
  email: string;
}

export async function listSaleStaff(): Promise<SaleStaffOption[]> {
  const rows = await db
    .selectDistinct({
      id: users.id,
      name: users.name,
      email: users.email,
    })
    .from(sales)
    .innerJoin(users, eq(users.id, sales.soldBy))
    .orderBy(users.name);
  return rows;
}

// ---------------------------------------------------------------------------
// Dashboard summary (Phase 7 Part 4)
// ---------------------------------------------------------------------------

export interface DashboardTotals {
  saleCount: number;
  totalAmount: number;
}

export interface DashboardRecentSale {
  id: string;
  soldAt: Date;
  productName: string;
  size: string | null;
  quantity: number;
  unitPrice: string;
  totalAmount: string;
  stockSource: SaleStockSource;
}

export interface DashboardTopProduct {
  productId: string;
  productName: string;
  units: number;
  revenue: number;
}

export interface DashboardSummary {
  thisWeek: DashboardTotals;
  thisMonth: DashboardTotals;
  allTime: DashboardTotals;
  recentSales: DashboardRecentSale[];
  topProductsThisMonth: DashboardTopProduct[];
}

/** Totals (count + non-voided amount) for sales since `from` (inclusive). */
async function totalsSince(from: Date | null): Promise<DashboardTotals> {
  const conds: SQL[] = [eq(sales.isVoided, false)];
  if (from) conds.push(gte(sales.soldAt, from));
  const [row] = await db
    .select({
      saleCount: sql<number>`count(*)::int`,
      totalAmount: sql<number>`coalesce(sum(${sales.totalAmount}), 0)::float8`,
    })
    .from(sales)
    .where(and(...conds));
  return { saleCount: row?.saleCount ?? 0, totalAmount: row?.totalAmount ?? 0 };
}

/**
 * Build the dashboard summary. All sums exclude voided sales. Week is the
 * current ISO week (Mon–Sun); month is the current calendar month. Uses the
 * server's local clock (documented limitation — refine to per-viewer tz later).
 *
 * `viewerRole` / `viewerId` are accepted for forward-compatibility (e.g. a
 * future per-staff dashboard); the summary itself is global for now.
 */
export async function getDashboardSummary(
  _viewerRole: UserRole,
  _viewerId: string,
  now: Date = new Date(),
): Promise<DashboardSummary> {
  // Start of ISO week (Monday) at 00:00 local.
  const startOfWeek = (() => {
    const d = new Date(now);
    const day = (d.getDay() + 6) % 7; // 0 = Monday
    d.setDate(d.getDate() - day);
    d.setHours(0, 0, 0, 0);
    return d;
  })();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [thisWeek, thisMonth, allTime, recentRows, topRows] = await Promise.all([
    totalsSince(startOfWeek),
    totalsSince(startOfMonth),
    totalsSince(null),

    db
      .select({
        id: sales.id,
        soldAt: sales.soldAt,
        productName: sales.productNameSnapshot,
        size: sales.sizeSnapshot,
        quantity: sales.quantity,
        unitPrice: sales.unitPrice,
        totalAmount: sales.totalAmount,
        stockSource: sales.stockSource,
      })
      .from(sales)
      .where(eq(sales.isVoided, false))
      .orderBy(desc(sales.soldAt), desc(sales.id))
      .limit(10),

    db
      .select({
        productId: sales.productId,
        productName: sql<string>`max(${sales.productNameSnapshot})`,
        units: sql<number>`sum(${sales.quantity})::int`,
        revenue: sql<number>`coalesce(sum(${sales.totalAmount}), 0)::float8`,
      })
      .from(sales)
      .where(and(eq(sales.isVoided, false), gte(sales.soldAt, startOfMonth)))
      .groupBy(sales.productId)
      .orderBy(sql`sum(${sales.quantity}) DESC`, sql`sum(${sales.totalAmount}) DESC`)
      .limit(10),
  ]);

  return {
    thisWeek,
    thisMonth,
    allTime,
    recentSales: recentRows as DashboardRecentSale[],
    topProductsThisMonth: topRows.map((r) => ({
      productId: r.productId,
      productName: r.productName,
      units: r.units,
      revenue: r.revenue,
    })),
  };
}
