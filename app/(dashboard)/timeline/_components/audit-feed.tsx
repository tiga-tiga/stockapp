import { History } from "lucide-react";
import type { AuditGroup } from "@/lib/audit/queries";
import { AuditGroupItem } from "./audit-group-item";
import { dayBucketKey } from "@/lib/audit/format";
import { AuditTime } from "./audit-time";

interface Props {
  groups: AuditGroup[];
  hasFilters: boolean;
  /** If true, the underlying log is empty (not just zero matches). */
  isLogEmpty: boolean;
}

export function AuditFeed({ groups, hasFilters, isLogEmpty }: Props) {
  if (groups.length === 0) {
    if (isLogEmpty && !hasFilters) {
      return <Empty primary="No activity yet." secondary="Changes you make in the inventory will appear here." />;
    }
    return (
      <Empty
        primary="No activity matches these filters"
        secondary="Try widening the date range or removing some filters."
        showClearLink
      />
    );
  }

  // Bucket groups by day (UTC date for SSR/CSR stability; label is locale-aware).
  const dayBuckets: Array<{ key: string; iso: string; items: AuditGroup[] }> = [];
  for (const g of groups) {
    const iso = g.occurredAt.toISOString();
    const key = dayBucketKey(iso);
    const last = dayBuckets[dayBuckets.length - 1];
    if (last && last.key === key) last.items.push(g);
    else dayBuckets.push({ key, iso, items: [g] });
  }

  return (
    <div className="divide-y rounded-md border bg-card">
      {dayBuckets.map((bucket) => (
        <div key={bucket.key}>
          <div className="sticky top-0 z-10 border-b bg-muted/60 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur">
            <AuditTime iso={bucket.iso} mode="day-header" />
          </div>
          <ul className="divide-y">
            {bucket.items.map((g) => (
              <li key={g.groupKey}>
                <AuditGroupItem group={g} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Empty({
  primary,
  secondary,
  showClearLink,
}: {
  primary: string;
  secondary: string;
  showClearLink?: boolean;
}) {
  return (
    <div className="rounded-md border bg-card py-16 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-muted">
        <History className="h-5 w-5 text-muted-foreground" aria-hidden />
      </div>
      <p className="mt-3 text-sm font-medium">{primary}</p>
      <p className="mt-1 text-xs text-muted-foreground">{secondary}</p>
      {showClearLink && (
        <a
          href="/timeline"
          className="mt-3 inline-block text-xs text-primary hover:underline"
        >
          Clear filters
        </a>
      )}
    </div>
  );
}
