import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Upload } from "lucide-react";
import { auth } from "@/lib/auth";
import { can } from "@/lib/auth/permissions";
import { listImports, importsWithSnapshots } from "@/lib/imports/queries";
import { Button } from "@/components/ui/button";
import { RecentImportsTable } from "../_components/recent-imports-table";

export const dynamic = "force-dynamic";

export default async function ImportHistoryPage() {
  const session = await auth();
  const role = session!.user.role;

  if (!can(role, "inventory:import_history")) {
    redirect("/forbidden");
  }

  const [rows, rollbackableIds] = await Promise.all([
    listImports(50),
    importsWithSnapshots(),
  ]);
  const canRollback = can(role, "inventory:rollback");

  return (
    <div className="container max-w-6xl py-10">
      <div className="mb-6">
        <Button asChild variant="ghost" size="sm" className="mb-2 -ml-3">
          <Link href="/inventory/import">
            <ArrowLeft className="h-4 w-4" />
            Back to import
          </Link>
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Import history</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Last 50 imports. Rollback is available for the most recent 5 completed
              imports — older snapshots are pruned automatically.
            </p>
          </div>
          {can(role, "inventory:import") && (
            <Button asChild>
              <Link href="/inventory/import">
                <Upload className="h-4 w-4" />
                New import
              </Link>
            </Button>
          )}
        </div>
      </div>

      <RecentImportsTable
        rows={rows}
        canRollback={canRollback}
        rollbackableIds={rollbackableIds}
      />
    </div>
  );
}
