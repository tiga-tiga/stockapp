import Link from "next/link";
import { ArrowRight, ShoppingBag, TriangleAlert } from "lucide-react";
import { auth } from "@/lib/auth";
import { can } from "@/lib/auth/permissions";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { getDashboardSummary, type DashboardTotals } from "@/lib/sales/queries";
import { getLowStockSummary } from "@/lib/products/queries";
import { SOURCE_LABELS } from "@/lib/sales/constants";

export const dynamic = "force-dynamic";

const numberFormatter = new Intl.NumberFormat("en-US");
const aedFormatter = new Intl.NumberFormat("en-AE", {
  style: "currency",
  currency: "AED",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export default async function DashboardPage() {
  const session = await auth();
  const user = session!.user;

  const showLowStock =
    can(user.role, "product:edit_full") || user.role === "ADMIN";

  const [summary, lowStock] = await Promise.all([
    getDashboardSummary(user.role, user.id),
    showLowStock ? getLowStockSummary() : Promise.resolve(null),
  ]);

  const hasSales = summary.allTime.saleCount > 0;

  return (
    <div className="container max-w-5xl py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Welcome back, {user.name}.
        </p>
      </div>

      {lowStock && (
        <Card className="mb-6 border-amber-200 bg-amber-50/40">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-3">
              <TriangleAlert className="h-5 w-5 shrink-0 text-amber-600" />
              <div className="text-sm">
                <div className="font-medium">Low stock items</div>
                <div className="text-muted-foreground">
                  {numberFormatter.format(lowStock.zeroAll)} products with 0 stock
                  across all shops ·{" "}
                  {numberFormatter.format(lowStock.lowAny)} products with low stock
                  (1–5 in any shop)
                </div>
              </div>
            </div>
            <Link
              href="/inventory?stock=low_stock"
              className="inline-flex items-center gap-1 text-sm font-medium text-amber-700 hover:underline"
            >
              View <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>
      )}

      {/* Totals */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <TotalCard title="This Week" totals={summary.thisWeek} />
        <TotalCard title="This Month" totals={summary.thisMonth} />
        <TotalCard title="All Time" totals={summary.allTime} />
      </div>

      {!hasSales ? (
        <Card className="mt-6">
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <div className="rounded-full bg-muted p-3">
              <ShoppingBag className="h-6 w-6 text-muted-foreground" />
            </div>
            <p className="text-sm font-medium">No sales recorded yet</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Start by clicking the sell button on any product in the inventory.
            </p>
            <Link
              href="/inventory"
              className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              Go to inventory <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Recent sales */}
          <Card className="mt-6">
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Recent Sales</CardTitle>
              <Link
                href="/sales"
                className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
              >
                View all sales <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardHeader>
            <CardContent className="px-0 pb-2">
              <ul className="divide-y">
                {summary.recentSales.map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between gap-3 px-6 py-2 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-24 shrink-0 text-xs tabular-nums text-muted-foreground">
                        {timeFormatter.format(new Date(s.soldAt))}
                      </span>
                      <span className="truncate font-medium">
                        {[s.productName, s.size].filter(Boolean).join(" ")}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 tabular-nums">
                      <span className="text-muted-foreground">
                        {s.quantity} × {aedFormatter.format(Number(s.unitPrice))}
                      </span>
                      <Badge variant="outline" className="font-normal">
                        {SOURCE_LABELS[s.stockSource]}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          {/* Top products this month */}
          {summary.topProductsThisMonth.length > 0 && (
            <Card className="mt-6">
              <CardHeader>
                <CardTitle className="text-base">Top Products This Month</CardTitle>
              </CardHeader>
              <CardContent className="px-0 pb-2">
                <ol className="divide-y">
                  {summary.topProductsThisMonth.map((p, i) => (
                    <li
                      key={p.productId}
                      className="flex items-center justify-between gap-3 px-6 py-2 text-sm"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="w-5 shrink-0 text-xs tabular-nums text-muted-foreground">
                          {i + 1}.
                        </span>
                        <span className="truncate font-medium">{p.productName}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-4 tabular-nums text-muted-foreground">
                        <span>{numberFormatter.format(p.units)} units</span>
                        <span className="font-medium text-foreground">
                          {aedFormatter.format(p.revenue)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function TotalCard({ title, totals }: { title: string; totals: DashboardTotals }) {
  return (
    <Card>
      <CardContent className="py-5">
        <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {title}
        </div>
        <div className="mt-1 text-2xl font-semibold tabular-nums">
          {numberFormatter.format(totals.saleCount)}{" "}
          <span className="text-sm font-normal text-muted-foreground">sales</span>
        </div>
        <div className="mt-0.5 text-lg font-medium tabular-nums text-emerald-700">
          {aedFormatter.format(totals.totalAmount)}
        </div>
      </CardContent>
    </Card>
  );
}
