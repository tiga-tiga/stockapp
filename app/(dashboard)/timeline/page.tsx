import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { auditLog } from "@/lib/db/schema";
import { listAuditEntries, listAuditUsers } from "@/lib/audit/queries";
import { parseAuditSearchParams, resolveDateRange, hasAnyAuditFilter } from "@/lib/audit/url-params";
import { AuditSearch } from "./_components/audit-search";
import { AuditFilters } from "./_components/audit-filters";
import { AuditFeed } from "./_components/audit-feed";
import { AuditPagination } from "./_components/audit-pagination";
import { ExportCsvButton } from "./_components/export-csv-button";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const numberFormatter = new Intl.NumberFormat("en-US");

export default async function TimelinePage({ searchParams }: PageProps) {
  const session = await auth();
  const user = session!.user;

  if (!can(user.role, "audit:read_own")) {
    redirect("/forbidden");
  }

  const sp = await searchParams;
  const params = parseAuditSearchParams(sp);
  const { from, to } = resolveDateRange(params);

  // Parallel — feed + user filter options (ADMIN only).
  const [result, userOptions, isLogEmptyRow] = await Promise.all([
    listAuditEntries({
      search: params.q || undefined,
      actionTypes: params.actions,
      userIds: params.users,
      dateFrom: from ?? undefined,
      dateTo: to ?? undefined,
      page: params.page,
      pageSize: params.pageSize,
      viewerRole: user.role,
      viewerId: user.id,
    }),
    user.role === "ADMIN" ? listAuditUsers() : Promise.resolve([]),
    // Cheap probe: is the log empty for this viewer? Used to differentiate
    // "no matches" from "no activity yet".
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(auditLog)
      .limit(1),
  ]);

  const isLogEmpty = (isLogEmptyRow[0]?.n ?? 0) === 0;
  const canExport = can(user.role, "audit:export");

  return (
    <div className="flex h-screen flex-col">
      <div className="border-b bg-background px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Timeline</h1>
            <p className="text-sm text-muted-foreground">
              {numberFormatter.format(result.groups.length)} of{" "}
              {numberFormatter.format(result.total)} entries
            </p>
          </div>
          {canExport && <ExportCsvButton />}
        </div>
      </div>

      <div className="border-b bg-background px-6 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <AuditSearch />
          <AuditFilters role={user.role} userOptions={userOptions} />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4">
        <AuditFeed
          groups={result.groups}
          hasFilters={hasAnyAuditFilter(params)}
          isLogEmpty={isLogEmpty}
        />
      </div>

      <div className="border-t bg-background px-6 py-3">
        <AuditPagination total={result.total} />
      </div>
    </div>
  );
}
