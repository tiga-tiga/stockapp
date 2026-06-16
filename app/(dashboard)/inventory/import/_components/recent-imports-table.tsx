import Link from "next/link";
import { Undo2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ImportStatusBadge } from "./import-status-badge";
import { RollbackButton } from "./rollback-button";
import type { ImportSummary } from "@/lib/imports/queries";

interface Props {
  rows: ImportSummary[];
  canRollback: boolean;
  /** importIds whose snapshots still exist (rollback button enabled). */
  rollbackableIds: Set<string>;
}

const dateFmt = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function RecentImportsTable({ rows, canRollback, rollbackableIds }: Props) {
  if (rows.length === 0) {
    return (
      <div className="rounded-md border bg-muted/20">
        <EmptyState
          icon={Upload}
          title="No imports yet"
          description="Upload an Excel file to start importing products."
          action={
            <Button asChild size="sm">
              <Link href="/inventory/import">
                <Upload className="h-4 w-4" />
                Import a file
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="rounded-md border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>File</TableHead>
            <TableHead>Uploader</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Created</TableHead>
            <TableHead className="text-right">Updated</TableHead>
            <TableHead className="text-right">Deactivated</TableHead>
            <TableHead className="text-right">Errors</TableHead>
            <TableHead className="text-right" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            // Eligibility = the data still supports rollback. Distinct from
            // whether THIS viewer is allowed to perform it.
            const eligible =
              r.status === "COMPLETED" && rollbackableIds.has(r.id);
            return (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {dateFmt.format(r.createdAt)}
                </TableCell>
                <TableCell className="font-medium">
                  {r.status === "PENDING" ? (
                    <Link
                      href={`/inventory/import/${r.id}/preview`}
                      className="hover:underline"
                    >
                      {r.filename}
                    </Link>
                  ) : (
                    r.filename
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {r.uploaderName ?? "—"}
                </TableCell>
                <TableCell>
                  <ImportStatusBadge status={r.status} />
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {r.productsCreated ?? "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {r.productsUpdated ?? "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {r.productsDeactivated ?? "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {r.errorsCount ?? "—"}
                </TableCell>
                <TableCell className="text-right">
                  {r.status === "PENDING" ? (
                    <Link
                      href={`/inventory/import/${r.id}/preview`}
                      className="text-sm text-primary hover:underline"
                    >
                      Continue →
                    </Link>
                  ) : eligible && canRollback ? (
                    <RollbackInline importId={r.id} filename={r.filename} />
                  ) : eligible ? (
                    // Eligible row, but this viewer can't roll back — render a
                    // disabled affordance with an explanatory tooltip rather
                    // than hiding the action altogether.
                    <Button
                      variant="ghost"
                      size="sm"
                      className="gap-1.5 text-xs"
                      disabled
                      title="Admin only"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      Rollback
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function RollbackInline({ importId, filename }: { importId: string; filename: string }) {
  return <RollbackButton importId={importId} filename={filename} />;
}
