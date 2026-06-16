import ExcelJS from "exceljs";
import type { Product } from "@/lib/db/schema";
import { EXCEL_COLUMNS, SHEET_NAME } from "./schema";

/**
 * Build a SAVANNA-canonical xlsx Workbook from product rows and return the
 * raw bytes. The output is consumed by an export route handler / server
 * action that streams it to the browser.
 *
 * Styling:
 *  - Bold header row with the SAVANNA brand colour
 *  - First row frozen
 *  - PRICE formatted as AED currency
 *  - Barcode columns forced to TEXT (preserves leading zeros / 13-digit precision)
 *  - Approximate column widths
 */
export async function writeProductsToBuffer(rows: Product[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SAVANNA Inventory";
  wb.created = new Date();

  const ws = wb.addWorksheet(SHEET_NAME, {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  ws.columns = EXCEL_COLUMNS.map(({ header, field }) => ({
    header,
    key: field,
    width: columnWidth(field),
  }));

  // Header styling.
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.alignment = { vertical: "middle", horizontal: "left" };
  headerRow.height = 22;
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      // Neutral dark — matches the shadcn primary color in our default theme.
      fgColor: { argb: "FF171717" },
    };
    cell.border = {
      bottom: { style: "thin", color: { argb: "FF333333" } },
    };
  });

  // Body rows.
  for (const p of rows) {
    ws.addRow({
      brand: p.brand,
      category: p.category,
      season: p.season ?? "",
      productName: p.productName,
      glColor: p.glColor ?? "",
      savannaColor: p.savannaColor ?? "",
      price: p.price ?? "",
      size: p.size ?? "",
      vendorCode: p.vendorCode ?? "",
      glBarcode: p.glBarcode ?? "",
      glBarcode2: p.glBarcode2 ?? "",
      savannaBarcode: p.savannaBarcode ?? "",
      stockMainshop: p.stockMainshop,
      stockWebsite: p.stockWebsite,
      stockRetailer: p.stockRetailer,
      sold: p.sold,
      notes: p.notes ?? "",
    });
  }

  // Column-level formatting (must be applied AFTER addRow).
  const priceCol = ws.getColumn("price");
  if (priceCol) priceCol.numFmt = '"AED" #,##0.00';

  for (const key of ["savannaBarcode", "glBarcode", "glBarcode2", "vendorCode"] as const) {
    const col = ws.getColumn(key);
    if (col) col.numFmt = "@"; // TEXT format — no scientific notation, leading zeros preserved
  }

  for (const key of ["stockMainshop", "stockWebsite", "stockRetailer", "sold"] as const) {
    const col = ws.getColumn(key);
    if (col) col.numFmt = "0";
  }

  // Buffer.
  // exceljs returns a Node Buffer wrapped in ArrayBuffer typing on browser
  // builds; the cast keeps us strictly typed for Node consumers.
  const out = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return Buffer.from(out);
}

function columnWidth(field: string): number {
  switch (field) {
    case "productName":
    case "notes":
      return 32;
    case "savannaBarcode":
    case "glBarcode":
    case "glBarcode2":
      return 18;
    case "vendorCode":
    case "savannaColor":
    case "glColor":
    case "season":
      return 16;
    case "stockMainshop":
    case "stockWebsite":
    case "stockRetailer":
    case "sold":
    case "price":
      return 12;
    default:
      return 14;
  }
}
