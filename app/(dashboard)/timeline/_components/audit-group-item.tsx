import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AuditEntry, AuditActionType } from "@/lib/db/schema";
import { ACTION_TONE } from "@/lib/audit/constants";
import { labelForField } from "@/lib/audit/field-labels";
import type { AuditGroup } from "@/lib/audit/queries";
import { AuditTime } from "./audit-time";

interface Props {
  group: AuditGroup;
}

const toneClass: Record<keyof typeof ACTION_TONE | string, string> = {
  green: "bg-emerald-500",
  blue: "bg-sky-500",
  amber: "bg-amber-500",
  purple: "bg-violet-500",
  gray: "bg-zinc-400",
  outline: "border border-foreground/40 bg-transparent",
};

// Field-name → human label map lives in lib/audit/field-labels.ts so the
// CSV-export route handler can use the same translation. Aliased here for
// in-file brevity.
const labelFor = labelForField;

function fmt(v: string | null): string {
  if (v === null || v === undefined || v === "") return "—";
  return v;
}

function entityLabel(g: AuditGroup): string {
  const name = g.entity.displayName?.trim();
  if (name) return name;
  if (g.entity.type === "user") return "a user";
  return "a product";
}

const STOCK_DELTA_FIELDS = new Set([
  "stock_mainshop",
  "stock_website",
  "stock_retailer",
]);

function deltaIndicator(field: string, oldV: string | null, newV: string | null): string | null {
  if (!STOCK_DELTA_FIELDS.has(field)) return null;
  const a = Number(oldV);
  const b = Number(newV);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const d = b - a;
  if (d === 0) return null;
  return d > 0 ? `+${d}` : `${d}`;
}

const aedFmt = new Intl.NumberFormat("en-AE", {
  style: "currency",
  currency: "AED",
  minimumFractionDigits: 0,
});

const SOURCE_LABEL: Record<string, string> = {
  mainshop: "In House",
  website: "Website",
  retailer: "GL",
};

/**
 * A sale writes 3 audit rows under one correlation_id (two QUANTITY_UPDATED +
 * one SALE_RECORDED/SALE_VOIDED), all with the same in-transaction timestamp,
 * so `primaryAction` is ambiguous. Detect the sale row and let it drive the
 * group's header/body/tone instead.
 */
function findSaleEntry(g: AuditGroup): AuditEntry | null {
  return (
    g.entries.find(
      (e) => e.actionType === "SALE_RECORDED" || e.actionType === "SALE_VOIDED",
    ) ?? null
  );
}

function saleHeaderLine(g: AuditGroup, sale: AuditEntry): string {
  const m = (sale.metadata ?? {}) as Record<string, unknown>;
  const name = typeof m.productName === "string" ? m.productName : entityLabel(g);
  const qty = typeof m.quantity === "number" ? m.quantity : null;
  const verb = sale.actionType === "SALE_VOIDED" ? "Voided a sale" : "Recorded a sale";
  return qty ? `${verb} — ${name} ×${qty}` : `${verb} — ${name}`;
}

function saleBodyLine(sale: AuditEntry): string | null {
  const m = (sale.metadata ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof m.totalAmount === "string" || typeof m.totalAmount === "number") {
    parts.push(aedFmt.format(Number(m.totalAmount)));
  }
  if (typeof m.stockSource === "string") {
    parts.push(`from ${SOURCE_LABEL[m.stockSource] ?? m.stockSource}`);
  }
  if (typeof m.customer === "string" && m.customer) parts.push(`for ${m.customer}`);
  if (sale.actionType === "SALE_VOIDED" && typeof m.reason === "string" && m.reason) {
    parts.push(`reason: ${m.reason}`);
  }
  return parts.length ? parts.join(" · ") : null;
}

function headerLine(g: AuditGroup): string {
  const target = entityLabel(g);
  const action = g.primaryAction as AuditActionType;
  const entryCount = g.entries.length;
  const bulkSize = (() => {
    const m = (g.entries[0].metadata ?? {}) as Record<string, unknown>;
    return typeof m.bulk_size === "number" ? m.bulk_size : null;
  })();

  switch (action) {
    case "QUANTITY_UPDATED":
      if (bulkSize) return `Bulk update on ${bulkSize} products`;
      if (entryCount > 1) return `Updated ${entryCount} quantities on ${target}`;
      return `Updated quantity on ${target}`;
    case "PRODUCT_UPDATED":
      return entryCount > 1
        ? `Updated ${entryCount} fields on ${target}`
        : `Updated ${target}`;
    case "PRODUCT_CREATED":
      return `Created ${target}`;
    case "PRODUCT_DEACTIVATED":
      return `Deactivated ${target}`;
    case "PRODUCT_REACTIVATED":
      return `Reactivated ${target}`;
    case "PRODUCT_DELETED":
      return `Deleted ${target}`;
    case "USER_CREATED":
      return `Created user ${target}`;
    case "USER_UPDATED":
      return entryCount > 1
        ? `Updated ${entryCount} fields on user ${target}`
        : `Updated user ${target}`;
    case "USER_DELETED":
      return `Disabled user ${target}`;
    case "LOGIN":
      return `Signed in`;
    case "IMPORT":
      return `Imported data`;
    case "EXPORT":
      return `Exported data`;
    default:
      return `Action ${action}`;
  }
}

function bodyLine(g: AuditGroup): string | null {
  const action = g.primaryAction;
  if (action === "LOGIN") return null;

  // For bulk quantity updates, show the shop + the unique new value if there is one.
  if (action === "QUANTITY_UPDATED") {
    const fields = new Set(g.entries.map((e) => e.fieldChanged).filter(Boolean));
    const newValues = new Set(g.entries.map((e) => e.newValue).filter((v): v is string => v !== null));
    if (fields.size === 1 && newValues.size === 1) {
      const f = labelFor([...fields][0]!);
      const v = [...newValues][0];
      return `${f} set to ${v}`;
    }
    // Fall through to per-field listing below.
  }

  // EXPORT/IMPORT — read metadata.
  if (action === "EXPORT" || action === "IMPORT") {
    const m = (g.entries[0].metadata ?? {}) as Record<string, unknown>;
    if (typeof m.rowCount === "number") return `${m.rowCount.toLocaleString()} rows`;
    return null;
  }

  const interesting = g.entries.filter((e) => !!e.fieldChanged);
  if (interesting.length === 0) return null;

  const head = interesting.slice(0, 3).map(formatChange);
  const tail = interesting.length > 3 ? `, and ${interesting.length - 3} more` : "";
  return head.join(", ") + tail;
}

function formatChange(e: AuditEntry): string {
  const f = labelFor(e.fieldChanged);
  const delta = deltaIndicator(e.fieldChanged ?? "", e.oldValue, e.newValue);
  const oldV = fmt(e.oldValue);
  const newV = fmt(e.newValue);
  if (e.oldValue === null) return `${f}: ${newV}`;
  return delta ? `${f}: ${oldV} → ${newV} (${delta})` : `${f}: ${oldV} → ${newV}`;
}

export function AuditGroupItem({ group }: Props) {
  const sale = findSaleEntry(group);
  const tone = sale
    ? sale.actionType === "SALE_VOIDED"
      ? "amber"
      : "green"
    : ACTION_TONE[group.primaryAction] ?? "gray";
  const detailsBody = group.entries.filter((e) => e.fieldChanged);
  const header = sale ? saleHeaderLine(group, sale) : headerLine(group);
  const body = sale ? saleBodyLine(sale) : bodyLine(group);

  return (
    <div className="group/item relative flex gap-3 py-3 pl-1 pr-2">
      <div className="mt-1.5 shrink-0">
        <span
          aria-hidden
          className={cn(
            "block h-2.5 w-2.5 rounded-full",
            toneClass[tone],
          )}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="text-xs tabular-nums text-muted-foreground">
            <AuditTime iso={group.occurredAt.toISOString()} mode="time" />
          </span>
          <span className="text-foreground">
            <span className="font-medium">
              {group.actor.name}
              {group.actor.isActive === false && (
                <span className="ml-1 text-xs text-muted-foreground">(disabled)</span>
              )}
            </span>{" "}
            <span>{header}</span>
          </span>
        </div>

        {body && (
          <div className="mt-0.5 text-xs text-muted-foreground">{body}</div>
        )}

        {detailsBody.length > 0 && (
          <details className="mt-1.5 text-xs">
            <summary className="cursor-pointer select-none list-none text-muted-foreground hover:text-foreground">
              <span className="inline-flex items-center gap-1">
                details
                <ChevronDown className="h-3 w-3 transition-transform group-open/details:rotate-180" />
              </span>
            </summary>

            <div className="mt-2 rounded-md border bg-muted/30 p-3">
              {group.entity.displayName && (
                <div className="mb-2 text-xs">
                  <span className="text-muted-foreground">Entity: </span>
                  <span className="font-medium">{group.entity.displayName}</span>
                  {group.entity.savannaBarcode && (
                    <span className="ml-2 font-mono text-muted-foreground">
                      ({group.entity.savannaBarcode})
                    </span>
                  )}
                </div>
              )}
              <ul className="space-y-0.5">
                {detailsBody.map((e) => (
                  <li key={e.id} className="font-mono text-[11px]">
                    <span className="text-muted-foreground">•</span>{" "}
                    <span className="font-medium">{labelFor(e.fieldChanged)}</span>
                    {": "}
                    {e.oldValue === null ? (
                      <span>{fmt(e.newValue)}</span>
                    ) : (
                      <>
                        <span className="text-muted-foreground line-through">
                          {fmt(e.oldValue)}
                        </span>
                        {" → "}
                        <span>{fmt(e.newValue)}</span>
                        {(() => {
                          const d = deltaIndicator(e.fieldChanged ?? "", e.oldValue, e.newValue);
                          return d ? <span className="ml-1 text-emerald-700">{d}</span> : null;
                        })()}
                      </>
                    )}
                  </li>
                ))}
              </ul>

              {/* metadata reason (for deactivations) */}
              {(() => {
                const m = (group.entries[0].metadata ?? {}) as Record<string, unknown>;
                const reason = typeof m.reason === "string" ? m.reason : null;
                if (!reason) return null;
                return (
                  <div className="mt-2 text-[11px]">
                    <span className="text-muted-foreground">Reason: </span>
                    <span>{reason}</span>
                  </div>
                );
              })()}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
