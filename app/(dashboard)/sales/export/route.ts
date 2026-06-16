import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { listSales } from "@/lib/sales/queries";
import { parseSalesSearchParams, resolveSalesDateRange } from "@/lib/sales/url-params";
import { SOURCE_LABELS } from "@/lib/sales/constants";
import { logAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

const HARD_CAP = 50_000;

const CSV_COLUMNS = [
  "sold_at",
  "product",
  "size",
  "color",
  "savanna_barcode",
  "quantity",
  "unit_price",
  "total_amount",
  "stock_source",
  "customer",
  "staff",
  "status",
  "void_reason",
] as const;

function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ code: "UNAUTHENTICATED" }, { status: 401 });
  }
  const user = session.user;

  // CSV export of sales is ADMIN / EDITOR_FULL only (same gate as inventory export).
  if (user.role !== "ADMIN" && user.role !== "EDITOR_FULL") {
    return NextResponse.json({ code: "FORBIDDEN" }, { status: 403 });
  }

  const params = parseSalesSearchParams(req.nextUrl.searchParams);
  const { from, to } = resolveSalesDateRange(params);

  const result = await listSales({
    search: params.q || undefined,
    sources: params.sources,
    staff: params.staff,
    dateFrom: from ?? undefined,
    dateTo: to ?? undefined,
    showVoided: params.showVoided,
    sortBy: params.sortBy,
    sortDir: params.sortDir,
    page: 1,
    pageSize: HARD_CAP + 1,
  });

  if (result.rows.length > HARD_CAP) {
    return NextResponse.json({ code: "TOO_LARGE", limit: HARD_CAP }, { status: 413 });
  }

  const header = CSV_COLUMNS.join(",");
  const body = result.rows
    .map((s) =>
      [
        s.soldAt.toISOString(),
        s.productName,
        s.size ?? "",
        s.color ?? "",
        s.savannaBarcode ?? "",
        s.quantity,
        s.unitPrice,
        s.totalAmount,
        SOURCE_LABELS[s.stockSource],
        s.customerName ?? "",
        s.soldByName ?? "",
        s.isVoided ? "VOIDED" : "active",
        s.voidReason ?? "",
      ]
        .map(csvEscape)
        .join(","),
    )
    .join("\n");

  const csv = header + "\n" + body + (body ? "\n" : "");

  try {
    await logAudit({
      userId: user.id,
      userEmailSnapshot: user.email ?? null,
      actionType: "EXPORT",
      entityType: "system",
      metadata: {
        rowCount: result.rows.length,
        export: "sales",
        filters: {
          q: params.q || null,
          sources: params.sources,
          staff: params.staff,
          range: params.range,
          from: params.from,
          to: params.to,
          showVoided: params.showVoided,
        },
      },
    });
  } catch (err) {
    console.error("sales EXPORT audit failed:", err);
  }

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sales-${new Date()
        .toISOString()
        .slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
