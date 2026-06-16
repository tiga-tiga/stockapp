import { auditActionEnum, type AuditActionType } from "@/lib/db/schema";
import { DATE_RANGE_PRESETS, type DateRangePreset } from "./constants";

export interface AuditFeedSearchParams {
  q: string;
  actions: AuditActionType[];
  users: string[];
  /** Preset name (today/7d/30d/month) or "custom" when from/to are set explicitly. */
  range: DateRangePreset | null;
  /** Inclusive lower bound, ISO date-only string (YYYY-MM-DD). */
  from: string | null;
  /** Inclusive upper bound. */
  to: string | null;
  page: number;
  pageSize: number;
}

export const AUDIT_PAGE_SIZE_OPTIONS = [25, 50, 100] as const;
export type AuditPageSize = (typeof AUDIT_PAGE_SIZE_OPTIONS)[number];
export const AUDIT_DEFAULT_PAGE_SIZE: AuditPageSize = 50;

function isAuditPageSize(n: number): n is AuditPageSize {
  return (AUDIT_PAGE_SIZE_OPTIONS as readonly number[]).includes(n);
}

const ACTION_VALUES = new Set<string>(auditActionEnum.enumValues);

function getOne(
  src: URLSearchParams | Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  if (src instanceof URLSearchParams) return src.get(key) ?? undefined;
  const v = src[key];
  if (Array.isArray(v)) return v[0];
  return v;
}

function parseCsv(v: string | undefined): string[] {
  if (!v) return [];
  return v.split(",").map((s) => s.trim()).filter(Boolean);
}

function parseIsoDate(v: string | undefined): string | null {
  if (!v) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

export function parseAuditSearchParams(
  src: URLSearchParams | Record<string, string | string[] | undefined>,
): AuditFeedSearchParams {
  const rawActions = parseCsv(getOne(src, "action"));
  const actions = rawActions.filter((a): a is AuditActionType => ACTION_VALUES.has(a));

  const usersList = parseCsv(getOne(src, "user")).filter((u) =>
    /^[0-9a-f-]{36}$/i.test(u),
  );

  const rangeRaw = getOne(src, "range") as DateRangePreset | undefined;
  const range: DateRangePreset | null =
    rangeRaw && (DATE_RANGE_PRESETS as readonly string[]).includes(rangeRaw)
      ? rangeRaw
      : null;

  const from = parseIsoDate(getOne(src, "from"));
  const to = parseIsoDate(getOne(src, "to"));

  const page = Math.max(1, Number.parseInt(getOne(src, "page") ?? "1", 10) || 1);
  const pageSizeRaw = Number.parseInt(
    getOne(src, "pageSize") ?? String(AUDIT_DEFAULT_PAGE_SIZE),
    10,
  );
  const pageSize: AuditPageSize = isAuditPageSize(pageSizeRaw)
    ? pageSizeRaw
    : AUDIT_DEFAULT_PAGE_SIZE;

  return {
    q: (getOne(src, "q") ?? "").trim(),
    actions,
    users: usersList,
    range,
    from,
    to,
    page,
    pageSize,
  };
}

export function buildAuditSearchParams(
  current: AuditFeedSearchParams,
  patch: Partial<AuditFeedSearchParams>,
  opts: { keepPage?: boolean } = {},
): string {
  const merged: AuditFeedSearchParams = { ...current, ...patch };
  if (!opts.keepPage && !("page" in patch)) merged.page = 1;

  const p = new URLSearchParams();
  if (merged.q) p.set("q", merged.q);
  if (merged.actions.length) p.set("action", merged.actions.join(","));
  if (merged.users.length) p.set("user", merged.users.join(","));
  if (merged.range) p.set("range", merged.range);
  if (merged.from) p.set("from", merged.from);
  if (merged.to) p.set("to", merged.to);
  if (merged.page > 1) p.set("page", String(merged.page));
  if (merged.pageSize !== AUDIT_DEFAULT_PAGE_SIZE)
    p.set("pageSize", String(merged.pageSize));

  return p.toString();
}

export function hasAnyAuditFilter(p: AuditFeedSearchParams): boolean {
  return (
    !!p.q ||
    p.actions.length > 0 ||
    p.users.length > 0 ||
    p.range !== null ||
    p.from !== null ||
    p.to !== null
  );
}

/**
 * Resolve a preset (or explicit custom from/to) into actual Date bounds.
 * Returns `null` for either bound when not set.
 *
 * Returns *inclusive* bounds where:
 *  - from is the start-of-day in viewer's locale ("today" 00:00:00)
 *  - to is the end-of-day ("today" 23:59:59.999)
 *
 * Server runs in UTC; viewer might not. For app-internal filters the server
 * just uses absolute Date objects; the slight tz drift at the day boundary is
 * acceptable for an audit log.
 */
export function resolveDateRange(
  p: AuditFeedSearchParams,
  now: Date = new Date(),
): { from: Date | null; to: Date | null } {
  const startOfDay = (d: Date) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  };
  const endOfDay = (d: Date) => {
    const x = new Date(d);
    x.setHours(23, 59, 59, 999);
    return x;
  };

  if (p.range === "today") {
    return { from: startOfDay(now), to: endOfDay(now) };
  }
  if (p.range === "7d") {
    const f = new Date(now);
    f.setDate(f.getDate() - 6);
    return { from: startOfDay(f), to: endOfDay(now) };
  }
  if (p.range === "30d") {
    const f = new Date(now);
    f.setDate(f.getDate() - 29);
    return { from: startOfDay(f), to: endOfDay(now) };
  }
  if (p.range === "month") {
    const f = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: startOfDay(f), to: endOfDay(now) };
  }
  // Custom or no range — fall back to explicit from/to.
  return {
    from: p.from ? startOfDay(new Date(`${p.from}T00:00:00`)) : null,
    to: p.to ? endOfDay(new Date(`${p.to}T00:00:00`)) : null,
  };
}
