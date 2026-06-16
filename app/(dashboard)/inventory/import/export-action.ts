"use server";

import { auth } from "@/lib/auth";
import { assertCan, ForbiddenError } from "@/lib/auth/permissions";
import { listProducts } from "@/lib/products/queries";
import { writeProductsToBuffer } from "@/lib/excel/write";
import { logAudit } from "@/lib/audit";
import {
  parseProductSearchParams,
  type ProductListSearchParams,
} from "@/lib/products/url-params";

export type ExportErrorCode = "UNAUTHENTICATED" | "FORBIDDEN" | "TOO_LARGE" | "INTERNAL";

export type ExportResult =
  | {
      ok: true;
      /** Base64-encoded xlsx bytes. The client decodes to Blob + downloads. */
      base64: string;
      filename: string;
      rowCount: number;
    }
  | { ok: false; code: ExportErrorCode; message: string };

const HARD_CAP = 50_000;

function nowFilename(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `savanna-inventory-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.xlsx`;
}

/**
 * Build an xlsx from the inventory and return its bytes.
 *
 * `searchParamsString` is the same URL query string the inventory page reads,
 * so "current view" exports respect every filter, search term, and sort the
 * user can see. Pagination is ignored — all matching rows go into the file.
 *
 * `includeDeactivated` (ADMIN/EDITOR_FULL): also include is_active=false rows.
 */
export async function exportInventoryToExcel(input: {
  searchParamsString?: string;
  includeDeactivated?: boolean;
}): Promise<ExportResult> {
  const session = await auth();
  if (!session?.user?.id) return { ok: false, code: "UNAUTHENTICATED", message: "Sign in again." };

  try {
    assertCan(session.user.role, "inventory:export");
  } catch (e) {
    if (e instanceof ForbiddenError) {
      return { ok: false, code: "FORBIDDEN", message: "You can't export." };
    }
    throw e;
  }

  let params: ProductListSearchParams;
  try {
    const sp = new URLSearchParams(input.searchParamsString ?? "");
    params = parseProductSearchParams(sp);
  } catch {
    params = parseProductSearchParams({});
  }

  // Honour includeDeactivated only when the role actually has the permission
  // for it (ADMIN/EDITOR_FULL via product:deactivate or audit:read_all). Use
  // the existing toggle semantics: deactivate permission gates "show deactivated".
  const allowDeactivated =
    session.user.role === "ADMIN" || session.user.role === "EDITOR_FULL";
  const includeDeactivated = !!input.includeDeactivated && allowDeactivated;

  // Probe size with a cheap count first.
  const probe = await listProducts({
    search: params.q || undefined,
    categories: params.categories,
    seasons: params.seasons,
    colors: params.colors,
    sizes: params.sizes,
    stockStatus: params.stockStatus,
    shops: params.shops,
    sortBy: params.sortBy,
    sortDir: params.sortDir,
    page: 1,
    pageSize: 1,
    includeDeactivated,
  });
  if (probe.total > HARD_CAP) {
    return {
      ok: false,
      code: "TOO_LARGE",
      message: `Export capped at ${HARD_CAP.toLocaleString()} rows. Refine filters.`,
    };
  }

  const full = await listProducts({
    search: params.q || undefined,
    categories: params.categories,
    seasons: params.seasons,
    colors: params.colors,
    sizes: params.sizes,
    stockStatus: params.stockStatus,
    shops: params.shops,
    sortBy: params.sortBy,
    sortDir: params.sortDir,
    page: 1,
    pageSize: Math.min(probe.total, HARD_CAP),
    includeDeactivated,
  });

  let buffer: Buffer;
  try {
    buffer = await writeProductsToBuffer(full.rows);
  } catch (err) {
    console.error("exportInventoryToExcel write:", err);
    return { ok: false, code: "INTERNAL", message: "Failed to build the file." };
  }

  // Audit (best-effort — never fail the download on log failure).
  try {
    await logAudit({
      userId: session.user.id,
      userEmailSnapshot: session.user.email ?? null,
      actionType: "EXPORT",
      entityType: "system",
      metadata: {
        rowCount: full.rows.length,
        filtersApplied: {
          q: params.q || null,
          categories: params.categories,
          seasons: params.seasons,
          colors: params.colors,
          sizes: params.sizes,
          stockStatus: params.stockStatus,
          shops: params.shops,
        },
        includeDeactivated,
      },
    });
  } catch (err) {
    console.error("EXPORT audit failed:", err);
  }

  return {
    ok: true,
    base64: buffer.toString("base64"),
    filename: nowFilename(),
    rowCount: full.rows.length,
  };
}
