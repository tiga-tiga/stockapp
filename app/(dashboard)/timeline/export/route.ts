import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { can } from "@/lib/auth/permissions";
import { listAuditEntries } from "@/lib/audit/queries";
import { parseAuditSearchParams, resolveDateRange } from "@/lib/audit/url-params";
import { logAudit } from "@/lib/audit";
import { labelForField } from "@/lib/audit/field-labels";

export const dynamic = "force-dynamic";

const HARD_CAP = 10_000;

const CSV_COLUMNS = [
  "timestamp",
  "actor_name",
  "actor_email",
  "action_type",
  "entity_type",
  "entity_display",
  "field_changed",
  "old_value",
  "new_value",
  "correlation_id",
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

  if (!can(user.role, "audit:export")) {
    return NextResponse.json({ code: "FORBIDDEN" }, { status: 403 });
  }

  const params = parseAuditSearchParams(req.nextUrl.searchParams);
  const { from, to } = resolveDateRange(params);

  // Page 1 with HARD_CAP+1 entries so we can detect overflow without a full count.
  // We bypass the group-level pagination here: the export is raw rows, not grouped.
  // Easiest: request pageSize = HARD_CAP+1 in groups, then flatten entries.
  // For a fully-filtered audit log this stays bounded.
  const result = await listAuditEntries({
    search: params.q || undefined,
    actionTypes: params.actions,
    userIds: params.users,
    dateFrom: from ?? undefined,
    dateTo: to ?? undefined,
    page: 1,
    // groups, not rows — slightly over-collects but never undercounts.
    pageSize: HARD_CAP + 1,
    viewerRole: user.role,
    viewerId: user.id,
  });

  // Flatten groups into raw rows for the CSV.
  const rows = result.groups.flatMap((g) =>
    g.entries.map((e) => ({ group: g, entry: e })),
  );

  if (rows.length > HARD_CAP) {
    return NextResponse.json({ code: "TOO_LARGE", limit: HARD_CAP }, { status: 413 });
  }

  // Build CSV.
  const header = CSV_COLUMNS.join(",");
  const body = rows
    .map(({ group, entry }) =>
      [
        entry.createdAt.toISOString(),
        group.actor.name,
        group.actor.email,
        entry.actionType,
        entry.entityType,
        group.entity.displayName ?? "",
        // Render the human label (e.g. "GL BARCODE 2") rather than the DB
        // column name. Pre-rename rows with `field_changed = 'internal_barcode'`
        // also resolve to "GL BARCODE 2" via the legacy entry in the label
        // map, so the CSV reads consistently across the rename.
        labelForField(entry.fieldChanged),
        entry.oldValue ?? "",
        entry.newValue ?? "",
        entry.correlationId ?? "",
      ]
        .map(csvEscape)
        .join(","),
    )
    .join("\n");

  const csv = header + "\n" + body + (body ? "\n" : "");

  // Audit the export itself. Snapshot the filters so an auditor can reconstruct
  // what the requester actually pulled.
  try {
    await logAudit({
      userId: user.id,
      userEmailSnapshot: user.email ?? null,
      actionType: "EXPORT",
      entityType: "system",
      metadata: {
        rowCount: rows.length,
        filters: {
          q: params.q || null,
          actions: params.actions,
          users: params.users,
          range: params.range,
          from: params.from,
          to: params.to,
        },
      },
    });
  } catch (err) {
    // Never fail the download on audit-write failure — log & move on.
    console.error("EXPORT audit log failed:", err);
  }

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="timeline-${new Date()
        .toISOString()
        .slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
