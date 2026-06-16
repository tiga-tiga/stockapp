import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, AlertTriangle, CheckCircle2, FileSpreadsheet, PlusCircle, MinusCircle } from "lucide-react";
import { auth } from "@/lib/auth";
import { can } from "@/lib/auth/permissions";
import { getImport } from "@/lib/imports/queries";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ImportStatusBadge } from "../../_components/import-status-badge";
import { ConfirmBar } from "./_components/confirm-bar";
import { ErrorsDownloadButton } from "./_components/errors-download";
import { DetectedColumns } from "./_components/detected-columns";
import { buildErrorsCsv } from "@/lib/excel/errors-csv";
import type {
  DetectedColumn,
  ParseError,
  ParseWarning,
} from "@/lib/excel/parse";
import type {
  NewProductPreview,
  UpdatePreview,
  DeactivationPreview,
} from "@/lib/excel/classify";

// Vercel timeout: this page hosts the executeImport action.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

const dateFmt = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

interface PreviewSummary {
  rowsInFile: number;
  errors: ParseError[];
  warnings: ParseWarning[];
  newProducts: NewProductPreview[];
  updates: UpdatePreview[];
  deactivations: DeactivationPreview[];
  unchangedCount: number;
  /** Optional — populated by the tolerant header matcher. */
  headerRowNumber?: number | null;
  detectedColumns?: DetectedColumn[];
  /**
   * The `preview_summary` JSONB also carries the parsed rows themselves.
   * The preview page only reads `.length` from it.
   */
  parsedRows?: unknown[];
  /** Optional — populated by the stock-handling fix. */
  stockWarning?: {
    existingProductsWithStock: number;
    matchedRowsThatWouldZeroStock: number;
  };
}

export default async function ImportPreviewPage({ params }: PageProps) {
  const session = await auth();
  const role = session!.user.role;

  if (!can(role, "inventory:import")) {
    redirect("/forbidden");
  }

  const { id } = await params;
  const row = await getImport(id);
  if (!row) notFound();

  const summary = (row.imports.previewSummary as PreviewSummary | null) ?? null;
  if (!summary) {
    return (
      <div className="container max-w-3xl py-10">
        <h1 className="text-2xl font-semibold tracking-tight">Preview unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This import has no parsed summary — it may have been cleared by the
          retention policy. Try a fresh upload.
        </p>
        <Button asChild className="mt-4">
          <Link href="/inventory/import">Back to import</Link>
        </Button>
      </div>
    );
  }

  const isPending = row.imports.status === "PENDING";
  const errors = summary.errors ?? [];
  const updates = summary.updates ?? [];
  const newProducts = summary.newProducts ?? [];
  const deactivations = summary.deactivations ?? [];
  const unchanged = summary.unchangedCount ?? 0;
  const errorsCsv = buildErrorsCsv(errors);
  const detectedColumns = summary.detectedColumns ?? [];
  const headerRowNumber = summary.headerRowNumber ?? null;

  /**
   * Authoritative count of rows that passed parsing + Zod validation. This
   * is what executeImport uses for the catastrophic-failure guard. Fallback
   * to update+new in case an older summary doesn't carry parsedRows.
   */
  const validRowCount =
    summary.parsedRows?.length ?? updates.length + newProducts.length;

  const wouldDeactivateEverything =
    validRowCount === 0 && deactivations.length > 0;

  const hasNothingToDo =
    updates.length === 0 && newProducts.length === 0 && deactivations.length === 0;

  // Disable Confirm when the import would be a no-op OR when the 0-rows
  // guard would refuse on the server anyway. (Server is still authoritative.)
  const disableConfirm = hasNothingToDo || wouldDeactivateEverything;

  // Stock-zero warning: file would zero stock for many existing products.
  // Threshold per spec: > 100 absolute OR > 50% of stocked products.
  const stockWarning = summary.stockWarning ?? null;
  const showStockWarning =
    !!stockWarning &&
    stockWarning.matchedRowsThatWouldZeroStock > 0 &&
    (stockWarning.matchedRowsThatWouldZeroStock > 100 ||
      (stockWarning.existingProductsWithStock > 0 &&
        stockWarning.matchedRowsThatWouldZeroStock /
          stockWarning.existingProductsWithStock >
          0.5));

  return (
    <div className="container max-w-5xl py-10">
      <div className="mb-6">
        <Button asChild variant="ghost" size="sm" className="mb-2 -ml-3">
          <Link href="/inventory/import">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
              <FileSpreadsheet className="h-6 w-6 text-muted-foreground" />
              {row.imports.filename}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Uploaded by {row.uploaderName ?? row.uploaderEmail ?? "unknown"} at{" "}
              {dateFmt.format(row.imports.createdAt)} ·{" "}
              <ImportStatusBadge status={row.imports.status} />
            </p>
          </div>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <StatCard
          icon={<FileSpreadsheet className="h-4 w-4" />}
          label="Rows in file"
          value={summary.rowsInFile.toLocaleString()}
          tone="muted"
        />
        <StatCard
          icon={<CheckCircle2 className="h-4 w-4" />}
          label="Will update"
          value={updates.length.toLocaleString()}
          tone="info"
        />
        <StatCard
          icon={<PlusCircle className="h-4 w-4" />}
          label="Will create"
          value={newProducts.length.toLocaleString()}
          tone="success"
        />
        <StatCard
          icon={<MinusCircle className="h-4 w-4" />}
          label="Will deactivate"
          value={deactivations.length.toLocaleString()}
          tone="warning"
        />
        <StatCard
          icon={<AlertTriangle className="h-4 w-4" />}
          label="Errors (skipped)"
          value={errors.length.toLocaleString()}
          tone={errors.length > 0 ? "danger" : "muted"}
        />
      </div>

      <div className="mt-2 text-xs text-muted-foreground">
        {unchanged.toLocaleString()} rows are unchanged.
      </div>

      {wouldDeactivateEverything && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <div className="space-y-1">
            <div className="font-semibold text-destructive">
              0 valid rows parsed but the import would deactivate{" "}
              {deactivations.length.toLocaleString()} products.
            </div>
            <div className="text-muted-foreground">
              This is almost certainly a header-detection issue — review{" "}
              <em>Detected columns</em> below and check the source file. Confirm
              is disabled to prevent wiping the inventory.
            </div>
          </div>
        </div>
      )}

      {showStockWarning && stockWarning && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <div className="space-y-1">
            <div className="font-semibold text-destructive">
              Stock data warning
            </div>
            <div className="text-foreground">
              This import would set stock to <strong>0</strong> for{" "}
              <strong>
                {stockWarning.matchedRowsThatWouldZeroStock.toLocaleString()}
              </strong>{" "}
              products that currently have stock in the database
              {stockWarning.existingProductsWithStock > 0 && (
                <>
                  {" "}
                  (out of{" "}
                  {stockWarning.existingProductsWithStock.toLocaleString()}{" "}
                  stocked products)
                </>
              )}
              .
            </div>
            <div className="text-muted-foreground">
              If your Excel file does not contain stock data (only product
              info), tick the <em>Preserve existing stock values</em> option in
              the confirm bar below — empty cells will leave existing stock
              untouched. Explicit 0s in the file will still be respected.
            </div>
          </div>
        </div>
      )}

      {/* Errors section */}
      {errors.length > 0 && (
        <Section
          title={`Errors (${errors.length})`}
          subtitle="These rows will be skipped. Fix in the source file and re-upload."
          action={<ErrorsDownloadButton csv={errorsCsv} filename={`${row.imports.filename}-errors.csv`} />}
        >
          <PreviewTable
            cols={["Row", "Issue", "Sample"]}
            rows={errors.slice(0, 50).map((e) => [
              <span key="r" className="font-mono tabular-nums">{e.rowNumber}</span>,
              <span key="i" className="text-destructive">{e.reason}</span>,
              <span key="s" className="text-xs text-muted-foreground">
                {(e.sample.productName ?? "—") + " / " + (e.sample.size ?? "—")}
              </span>,
            ])}
            cap={errors.length > 50 ? errors.length - 50 : 0}
          />
        </Section>
      )}

      {/* New products section */}
      {newProducts.length > 0 && (
        <Section
          title={`New products (${newProducts.length})`}
          subtitle="These Savanna barcodes are not in the database yet."
        >
          <PreviewTable
            cols={["Row", "Name", "Savanna barcode", "Category", "Size"]}
            rows={newProducts.slice(0, 50).map((n) => [
              <span key="r" className="font-mono tabular-nums">{n.rowNumber}</span>,
              n.productName,
              <span key="b" className="font-mono text-xs">{n.savannaBarcode}</span>,
              n.category,
              n.size,
            ])}
            cap={newProducts.length > 50 ? newProducts.length - 50 : 0}
          />
        </Section>
      )}

      {/* Deactivations section */}
      {deactivations.length > 0 && (
        <Section
          title={`Will be deactivated (${deactivations.length})`}
          subtitle="Currently-active products whose barcode is not in this file."
        >
          <PreviewTable
            cols={["Name", "Savanna barcode"]}
            rows={deactivations.slice(0, 50).map((d) => [
              d.productName,
              <span key="b" className="font-mono text-xs">{d.savannaBarcode}</span>,
            ])}
            cap={deactivations.length > 50 ? deactivations.length - 50 : 0}
          />
        </Section>
      )}

      {/* Detected columns — header → canonical field mapping */}
      <DetectedColumns
        detected={detectedColumns}
        headerRowNumber={headerRowNumber}
      />

      {/* Confirm bar */}
      {isPending ? (
        <div className="sticky bottom-0 mt-8 -mx-4 border-t bg-background/95 px-4 py-3 backdrop-blur">
          <ConfirmBar
            importId={row.imports.id}
            hasNothingToDo={disableConfirm}
            highlightPreserveStock={showStockWarning}
          />
        </div>
      ) : (
        <div className="mt-8 rounded-md border bg-muted/30 px-3 py-3 text-sm text-muted-foreground">
          This import is no longer pending (status: {row.imports.status}).
        </div>
      )}
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone: "muted" | "info" | "success" | "warning" | "danger";
}) {
  const toneClass = {
    muted: "bg-card",
    info: "bg-sky-50 border-sky-200",
    success: "bg-emerald-50 border-emerald-200",
    warning: "bg-amber-50 border-amber-200",
    danger: "bg-red-50 border-red-200",
  }[tone];
  return (
    <Card className={toneClass}>
      <CardHeader className="space-y-1 p-3">
        <CardTitle className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          {icon}
          {label}
        </CardTitle>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
      </CardHeader>
    </Card>
  );
}

function Section({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <details open className="mt-6 group rounded-md border bg-card">
      <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-sm">
        <div>
          <div className="font-medium">{title}</div>
          {subtitle && (
            <div className="text-xs text-muted-foreground">{subtitle}</div>
          )}
        </div>
        {action}
      </summary>
      <div className="border-t">
        <CardContent className="p-0">{children}</CardContent>
      </div>
    </details>
  );
}

function PreviewTable({
  cols,
  rows,
  cap,
}: {
  cols: string[];
  rows: React.ReactNode[][];
  cap: number;
}) {
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            {cols.map((c) => (
              <TableHead key={c}>{c}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((cells, i) => (
            <TableRow key={i}>
              {cells.map((cell, j) => (
                <TableCell key={j} className="py-2 text-sm">
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {cap > 0 && (
        <div className="border-t bg-muted/30 px-3 py-2 text-center text-xs text-muted-foreground">
          {cap.toLocaleString()} more not shown.
        </div>
      )}
    </>
  );
}
