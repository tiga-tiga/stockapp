import type { ParseError } from "./parse";

/** Build a CSV blob of just the validation errors. Used by the preview page. */
export function buildErrorsCsv(errors: ParseError[]): string {
  const header = "row,reason,product_name,savanna_barcode,category,size";
  const body = errors
    .map((e) => {
      const cells = [
        String(e.rowNumber),
        e.reason,
        e.sample.productName ?? "",
        e.sample.savannaBarcode ?? "",
        e.sample.category ?? "",
        e.sample.size ?? "",
      ];
      return cells.map(csvEscape).join(",");
    })
    .join("\n");
  return header + "\n" + body + (body ? "\n" : "");
}

function csvEscape(v: string): string {
  if (v.includes(",") || v.includes('"') || v.includes("\n") || v.includes("\r")) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}
