import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { can } from "@/lib/auth/permissions";
import { listSales, listSaleStaff } from "@/lib/sales/queries";
import { parseSalesSearchParams, resolveSalesDateRange } from "@/lib/sales/url-params";
import { SalesSearch } from "./_components/sales-search";
import { SalesFilters } from "./_components/sales-filters";
import { SalesTable } from "./_components/sales-table";
import { SalesPagination } from "./_components/sales-pagination";
import { SalesExportButton } from "./_components/sales-export-button";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const numberFormatter = new Intl.NumberFormat("en-US");
const aedFormatter = new Intl.NumberFormat("en-AE", {
  style: "currency",
  currency: "AED",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export default async function SalesPage({ searchParams }: PageProps) {
  const session = await auth();
  const role = session!.user.role;
  if (!can(role, "sale:read")) redirect("/forbidden");

  const sp = await searchParams;
  const params = parseSalesSearchParams(sp);
  const { from, to } = resolveSalesDateRange(params);

  const canExport = role === "ADMIN" || role === "EDITOR_FULL";

  const [{ rows, total, totalAmount }, staffOptions] = await Promise.all([
    listSales({
      search: params.q || undefined,
      sources: params.sources,
      staff: params.staff,
      dateFrom: from ?? undefined,
      dateTo: to ?? undefined,
      showVoided: params.showVoided,
      sortBy: params.sortBy,
      sortDir: params.sortDir,
      page: params.page,
      pageSize: params.pageSize,
    }),
    listSaleStaff(),
  ]);

  return (
    <div className="flex h-screen flex-col">
      <div className="border-b bg-background px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Sales</h1>
            <p className="text-sm text-muted-foreground">
              Showing {numberFormatter.format(rows.length)} of{" "}
              {numberFormatter.format(total)} sales · Total:{" "}
              <span className="font-medium text-foreground">
                {aedFormatter.format(totalAmount)}
              </span>
              <span className="ml-1 text-xs">(non-voided)</span>
            </p>
          </div>
          {canExport && <SalesExportButton />}
        </div>
      </div>

      <div className="border-b bg-background px-6 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <SalesSearch />
          <SalesFilters staffOptions={staffOptions} />
        </div>
      </div>

      <div className="flex-1 overflow-hidden px-6 py-4">
        <SalesTable rows={rows} role={role} />
      </div>

      <div className="border-t bg-background px-6 py-3">
        <SalesPagination total={total} />
      </div>
    </div>
  );
}
