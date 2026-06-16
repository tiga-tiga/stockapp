import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Clock, History, Info } from "lucide-react";
import { auth } from "@/lib/auth";
import { can } from "@/lib/auth/permissions";
import { listImports, getPendingImport, importsWithSnapshots } from "@/lib/imports/queries";
import { Button } from "@/components/ui/button";
import { UploadForm } from "./_components/upload-form";
import { RecentImportsTable } from "./_components/recent-imports-table";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ImportErrorCode } from "./actions";

export const dynamic = "force-dynamic";

const errorMessages: Record<ImportErrorCode, string> = {
  UNAUTHENTICATED: "Your session expired. Please sign in again.",
  FORBIDDEN: "You don't have permission to import.",
  PENDING_EXISTS: "Another import is already in progress.",
  FILE_TOO_LARGE: "File too large (max 10 MB).",
  FILE_INVALID: "That doesn't look like a valid .xlsx file.",
  NOT_FOUND: "Import not found.",
  WRONG_STATUS: "Import is no longer in the expected state.",
  NO_VALID_ROWS:
    "No valid rows found in the file. Refusing to deactivate all inventory — review the preview's 'Detected columns' section.",
  INTERNAL: "Something went wrong. Try again.",
};

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const dateFmt = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export default async function ImportLandingPage({ searchParams }: PageProps) {
  const session = await auth();
  const role = session!.user.role;

  if (!can(role, "inventory:import") && !can(role, "inventory:import_history")) {
    redirect("/forbidden");
  }

  const sp = await searchParams;
  const errCode = (sp.error as ImportErrorCode | undefined) ?? null;
  const errMessage =
    errCode && errCode in errorMessages ? errorMessages[errCode] : null;

  const canUpload = can(role, "inventory:import");
  const canRollback = can(role, "inventory:rollback");

  const [pending, recentImports, rollbackableIds] = await Promise.all([
    canUpload ? getPendingImport() : Promise.resolve(null),
    listImports(5),
    importsWithSnapshots(),
  ]);

  // If MY pending import exists, jump straight to its preview.
  if (pending && pending.uploaderEmail === session!.user.email) {
    redirect(`/inventory/import/${pending.id}/preview`);
  }

  const blockedByOther = pending && pending.uploaderEmail !== session!.user.email;

  return (
    <div className="container max-w-4xl py-10">
      <div className="mb-6">
        <Button asChild variant="ghost" size="sm" className="mb-2 -ml-3">
          <Link href="/inventory">
            <ArrowLeft className="h-4 w-4" />
            Back to inventory
          </Link>
        </Button>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Import Inventory</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Upload an .xlsx in the SAVANNA-canonical format. You&apos;ll get a preview
              before anything is written.
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/inventory/import/history">
              <History className="h-4 w-4" />
              Full history
            </Link>
          </Button>
        </div>
      </div>

      {errMessage && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {errMessage}
        </div>
      )}

      {blockedByOther && pending && (
        <Card className="mb-6 border-amber-500/40 bg-amber-50/50">
          <CardHeader className="py-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-600" />
              Another import is in progress
            </CardTitle>
            <CardDescription>
              <strong>{pending.uploaderName ?? pending.uploaderEmail}</strong> started{" "}
              <em>{pending.filename}</em> at {dateFmt.format(pending.createdAt)}. Wait for it
              to finish or ask them to cancel before uploading a new file.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {canUpload && (
        <Card className="mb-8">
          <CardHeader>
            <CardTitle className="text-base">Upload a file</CardTitle>
            <CardDescription className="flex items-start gap-2">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                The file must have headers matching the canonical schema. Matching key
                is <strong>SAVANNA BARCODE</strong>. Products not in the file will be
                deactivated.
              </span>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <UploadForm disabled={!!blockedByOther} />
          </CardContent>
        </Card>
      )}

      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Recent imports
        </h2>
        <RecentImportsTable
          rows={recentImports}
          canRollback={canRollback}
          rollbackableIds={rollbackableIds}
        />
      </div>
    </div>
  );
}
