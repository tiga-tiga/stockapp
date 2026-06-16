import { auth } from "@/lib/auth";
import { listProducts } from "@/lib/products/queries";
import { parseProductSearchParams } from "@/lib/products/url-params";
import { ActionButtons } from "./_components/action-buttons";
import { SearchBox } from "./_components/search-box";
import { FilterBar } from "./_components/filter-bar";
import { InventoryTable } from "./_components/inventory-table";
import { InventoryPagination } from "./_components/pagination";
import { InventoryActionsProvider } from "./_components/inventory-actions-provider";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const numberFormatter = new Intl.NumberFormat("en-US");

export default async function InventoryPage({ searchParams }: PageProps) {
  const session = await auth();
  const role = session!.user.role;

  const sp = await searchParams;
  const params = parseProductSearchParams(sp);

  const { rows, total, facets } = await listProducts({
    search: params.q || undefined,
    categories: params.categories,
    seasons: params.seasons,
    colors: params.colors,
    sizes: params.sizes,
    stockStatus: params.stockStatus,
    shops: params.shops,
    sortBy: params.sortBy,
    sortDir: params.sortDir,
    page: params.page,
    pageSize: params.pageSize,
    includeDeactivated: params.includeDeactivated,
  });

  return (
    <InventoryActionsProvider role={role} facets={facets}>
      <div className="flex h-screen flex-col">
        <div className="border-b bg-background px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Inventory</h1>
              <p className="text-sm text-muted-foreground">
                {numberFormatter.format(rows.length)} of {numberFormatter.format(total)}{" "}
                products
                {params.includeDeactivated && (
                  <span className="ml-2 text-xs italic">(incl. deactivated)</span>
                )}
              </p>
            </div>
            <ActionButtons role={role} />
          </div>
        </div>

        <div className="border-b bg-background px-6 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox />
            <FilterBar facets={facets} role={role} />
          </div>
        </div>

        <div className="flex-1 overflow-hidden px-6 py-4">
          <InventoryTable rows={rows} searchQuery={params.q} role={role} />
        </div>

        <div className="border-t bg-background px-6 py-3">
          <InventoryPagination total={total} />
        </div>
      </div>
    </InventoryActionsProvider>
  );
}
