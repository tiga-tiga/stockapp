import { cn } from "@/lib/utils";
import { EXCEL_COLUMNS, REQUIRED_FIELDS, type ExcelField } from "@/lib/excel/schema";
import type { DetectedColumn } from "@/lib/excel/parse";

interface Props {
  detected: DetectedColumn[];
  headerRowNumber: number | null;
}

function canonicalLabel(field: ExcelField): string {
  return EXCEL_COLUMNS.find((c) => c.field === field)?.header ?? field;
}

/**
 * Renders the header → canonical-field mapping the parser used.
 *
 * Pure presentation — no client state, so it ships as a server component
 * even though it's nested inside an interactive preview page.
 */
export function DetectedColumns({ detected, headerRowNumber }: Props) {
  if (!detected || detected.length === 0) return null;

  const matchedCount = detected.filter((d) => d.matchType !== "ignored").length;
  const ignoredCount = detected.length - matchedCount;

  // Optional canonical columns the file didn't provide. Missing required
  // columns are reported separately as a hard error before we get here.
  const matchedFields = new Set(
    detected.filter((d) => d.field !== null).map((d) => d.field),
  );
  const missingOptional = EXCEL_COLUMNS.filter(
    (c) =>
      !(REQUIRED_FIELDS as readonly ExcelField[]).includes(c.field) &&
      !matchedFields.has(c.field),
  );

  return (
    <details className="mt-6 rounded-md border bg-card">
      <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-sm">
        <div>
          <div className="font-medium">Detected columns ({detected.length})</div>
          <div className="text-xs text-muted-foreground">
            {matchedCount} matched
            {ignoredCount > 0 && ` · ${ignoredCount} ignored`}
            {missingOptional.length > 0 && ` · ${missingOptional.length} optional missing`}
            {headerRowNumber != null && ` · header row ${headerRowNumber}`}
          </div>
        </div>
      </summary>
      <div className="border-t">
        <ul className="divide-y text-sm">
          {detected.map((d) => {
            const ignored = d.matchType === "ignored" || d.field === null;
            const inferred = d.matchType === "inferred";
            return (
              <li
                key={`${d.columnIndex}-${d.excelHeader}`}
                className={cn(
                  "flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5",
                  ignored && "text-muted-foreground",
                )}
              >
                <span className="w-8 shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                  {columnLetter(d.columnIndex)}
                </span>
                {d.excelHeader ? (
                  <span className="font-medium">{d.excelHeader}</span>
                ) : (
                  <span className="italic text-muted-foreground">
                    [empty header]
                  </span>
                )}
                <span className="text-muted-foreground">→</span>
                {d.field ? (
                  <span className="font-mono text-xs">
                    {canonicalLabel(d.field)}
                    {inferred && (
                      <span className="ml-1 not-italic text-muted-foreground">
                        (inferred from position)
                      </span>
                    )}
                    {d.fromMerge && (
                      <span className="ml-1 not-italic text-muted-foreground">
                        (from merged cell)
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="italic text-muted-foreground">
                    (ignored — no match)
                  </span>
                )}
                {d.matchType === "alias" && (
                  <span className="ml-auto rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-amber-800">
                    via alias
                  </span>
                )}
                {inferred && (
                  <span className="ml-auto rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-sky-800">
                    inferred
                  </span>
                )}
                {d.fromMerge && !inferred && (
                  <span className="ml-auto rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-violet-800">
                    merged
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {missingOptional.length > 0 && (
          <div className="border-t bg-muted/20 px-3 py-2">
            <div className="text-xs font-medium text-muted-foreground">
              Missing optional columns
            </div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {missingOptional.map((c) => (
                <span
                  key={c.field}
                  className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                >
                  {c.header}
                </span>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              New products use 0 for these. Existing products keep their current
              values when &ldquo;preserve existing stock&rdquo; is on.
            </p>
          </div>
        )}
      </div>
    </details>
  );
}

/** Convert 1-based column index to Excel letter ('A', 'B', ..., 'AA'). */
function columnLetter(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const rem = (x - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s || "?";
}
