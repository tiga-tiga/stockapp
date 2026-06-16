import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import { products, type Product } from "@/lib/db/schema";
import {
  compareSizes,
  SHOP_KEYS,
  type SortableColumn,
  type SortDir,
  type ShopKey,
  type StockStatus,
} from "./constants";

export interface ProductListParams {
  search?: string;
  categories?: string[];
  seasons?: string[];
  colors?: string[];
  sizes?: string[];
  stockStatus?: StockStatus;
  /** Selected stock locations. Undefined / empty / all-three → any shop. */
  shops?: ShopKey[];
  sortBy?: SortableColumn | null;
  sortDir?: SortDir;
  page: number;
  pageSize: number;
  /** When true, do not filter on is_active. Default false. */
  includeDeactivated?: boolean;
}

export interface Facet {
  value: string;
  count: number;
}

export interface ProductListResult {
  rows: Product[];
  total: number;
  facets: {
    categories: Facet[];
    seasons: Facet[];
    colors: Facet[];
    sizes: Facet[];
  };
}

const sortColumnMap = {
  productName: products.productName,
  category: products.category,
  season: products.season,
  glColor: products.glColor,
  savannaColor: products.savannaColor,
  size: products.size,
  price: products.price,
  vendorCode: products.vendorCode,
  glBarcode: products.glBarcode,
  glBarcode2: products.glBarcode2,
  savannaBarcode: products.savannaBarcode,
  stockMainshop: products.stockMainshop,
  stockWebsite: products.stockWebsite,
  stockRetailer: products.stockRetailer,
  sold: products.sold,
  notes: products.notes,
} as const satisfies Record<SortableColumn, unknown>;

/** Map a shop key to its products stock column. */
const SHOP_COLUMN: Record<ShopKey, AnyPgColumn> = {
  mainshop: products.stockMainshop,
  website: products.stockWebsite,
  retailer: products.stockRetailer,
};

/**
 * Build the WHERE conditions shared by the main query, the count query,
 * and the facet queries. Pass `excludeFacet` to omit the matching predicate
 * when computing that facet's counts (so the facet still includes values the
 * user could click).
 */
function buildConditions(
  p: ProductListParams,
  excludeFacet?: "category" | "season" | "color" | "size",
): SQL[] {
  const conds: SQL[] = [];
  if (!p.includeDeactivated) conds.push(eq(products.isActive, true));

  // --- Search ----------------------------------------------------------
  const q = p.search?.trim();
  if (q) {
    const isAllDigits = /^\d+$/.test(q);
    if (isAllDigits) {
      // Barcode prefix match across all 4 code columns.
      const prefix = `${q}%`;
      conds.push(
        or(
          sql`${products.glBarcode} LIKE ${prefix}`,
          sql`${products.glBarcode2} LIKE ${prefix}`,
          sql`${products.savannaBarcode} LIKE ${prefix}`,
          sql`${products.vendorCode} LIKE ${prefix}`,
        )!,
      );
    } else {
      // Trigram similarity on product_name + ILIKE prefix on vendor_code.
      // The `%` operator uses the trigram index; we tune similarity threshold
      // via similarity() in the ORDER BY rather than set_limit().
      const prefix = `${q}%`;
      conds.push(
        or(
          sql`${products.productName} % ${q}`,
          sql`${products.vendorCode} ILIKE ${prefix}`,
        )!,
      );
    }
  }

  // --- Multi-select filters -------------------------------------------
  if (excludeFacet !== "category" && p.categories?.length) {
    conds.push(inArray(products.category, p.categories));
  }
  if (excludeFacet !== "season" && p.seasons?.length) {
    conds.push(inArray(products.season, p.seasons));
  }
  if (excludeFacet !== "color" && p.colors?.length) {
    conds.push(inArray(products.savannaColor, p.colors));
  }
  if (excludeFacet !== "size" && p.sizes?.length) {
    conds.push(inArray(products.size, p.sizes));
  }

  // --- Stock × Shop ---------------------------------------------------
  // The shop filter is a multi-select. Empty / all-three means "any shop".
  const stock = p.stockStatus ?? "any";
  const selectedShops =
    p.shops && p.shops.length > 0 ? p.shops : [...SHOP_KEYS];
  if (stock !== "any") {
    const conditionFor = (col: AnyPgColumn): SQL => {
      switch (stock) {
        case "in_stock":
          return gt(col, 0);
        case "low_stock":
          return sql`${col} BETWEEN 1 AND 5`;
        case "out_of_stock":
          return eq(col, 0);
      }
    };
    const perShop = selectedShops.map((s) => conditionFor(SHOP_COLUMN[s]));
    // out_of_stock means 0 in *every* selected shop (AND); the others mean the
    // status holds in *any* selected shop (OR).
    if (perShop.length === 1) {
      conds.push(perShop[0]);
    } else if (stock === "out_of_stock") {
      conds.push(and(...perShop)!);
    } else {
      conds.push(or(...perShop)!);
    }
  }

  return conds;
}

function buildOrderBy(p: ProductListParams): SQL[] {
  const q = p.search?.trim();
  const isNameSearch = !!q && !/^\d+$/.test(q);

  // When a name search is active, similarity ordering surfaces close matches first.
  if (isNameSearch && !p.sortBy) {
    return [
      sql`similarity(${products.productName}, ${q}) DESC`,
      asc(products.productName),
    ];
  }

  const sortBy = p.sortBy ?? "productName";
  const dir = p.sortDir ?? "asc";
  const col = sortColumnMap[sortBy];
  return [
    dir === "desc" ? desc(col) : asc(col),
    // Tiebreaker for stable pagination.
    asc(products.id),
  ];
}

export async function listProducts(
  params: ProductListParams,
): Promise<ProductListResult> {
  const baseConds = buildConditions(params);
  // Drizzle accepts undefined for "no WHERE" — but typing here keeps things explicit.
  const where = baseConds.length > 0 ? and(...baseConds) : undefined;

  const offset = (params.page - 1) * params.pageSize;
  const orderBy = buildOrderBy(params);

  // Run all queries in parallel.
  const [rows, [{ total }], catRaw, seasonRaw, colorRaw, sizeRaw] =
    await Promise.all([
      db
        .select()
        .from(products)
        .where(where)
        .orderBy(...orderBy)
        .limit(params.pageSize)
        .offset(offset),

      db
        .select({ total: sql<number>`count(*)::int` })
        .from(products)
        .where(where),

      facetQuery(params, "category"),
      facetQuery(params, "season"),
      facetQuery(params, "color"),
      facetQuery(params, "size"),
    ]);

  return {
    rows,
    total,
    facets: {
      categories: catRaw,
      seasons: seasonRaw,
      colors: colorRaw,
      sizes: sizeRaw.sort((a, b) => compareSizes(a.value, b.value)),
    },
  };
}

export interface LowStockSummary {
  /** Active products with 0 stock across all three shops. */
  zeroAll: number;
  /** Active products with low stock (1–5) in any shop. */
  lowAny: number;
}

/** Dashboard low-stock counts (ADMIN / EDITOR_FULL). Active products only. */
export async function getLowStockSummary(): Promise<LowStockSummary> {
  const [row] = await db
    .select({
      zeroAll: sql<number>`count(*) FILTER (WHERE ${products.stockMainshop} = 0 AND ${products.stockWebsite} = 0 AND ${products.stockRetailer} = 0)::int`,
      lowAny: sql<number>`count(*) FILTER (WHERE ${products.stockMainshop} BETWEEN 1 AND 5 OR ${products.stockWebsite} BETWEEN 1 AND 5 OR ${products.stockRetailer} BETWEEN 1 AND 5)::int`,
    })
    .from(products)
    .where(eq(products.isActive, true));
  return { zeroAll: row?.zeroAll ?? 0, lowAny: row?.lowAny ?? 0 };
}

async function facetQuery(
  params: ProductListParams,
  dim: "category" | "season" | "color" | "size",
): Promise<Facet[]> {
  const col =
    dim === "category"
      ? products.category
      : dim === "season"
        ? products.season
        : dim === "color"
          ? products.savannaColor
          : products.size;

  const conds = buildConditions(params, dim);
  conds.push(isNotNull(col));

  const rows = await db
    .select({
      value: col,
      count: sql<number>`count(*)::int`,
    })
    .from(products)
    .where(and(...conds))
    .groupBy(col)
    .orderBy(asc(col));

  return rows
    .filter((r): r is { value: string; count: number } => r.value !== null)
    .map((r) => ({ value: r.value, count: r.count }));
}
