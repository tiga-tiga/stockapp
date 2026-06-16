import "dotenv/config";
import { drizzle } from "drizzle-orm/vercel-postgres";
import { sql } from "@vercel/postgres";
import { sql as dsql } from "drizzle-orm";
import { products } from "../lib/db/schema";

/**
 * Idempotent product seeder. Skips entirely if any product already exists.
 * Real Excel import lands in Phase 5.
 */

interface Sample {
  category: string;
  season: string | null;
  productName: string;
  glColor: string | null;
  savannaColor: string | null;
  size: string | null;
  price: string | null;
  vendorCode: string | null;
  glBarcode: string | null;
  glBarcode2: string | null;
  savannaBarcode: string | null;
  stockMainshop: number;
  stockRetailer: number;
  sold: number;
  notes?: string | null;
}

const samples: Sample[] = [
  // Dresses
  { category: "Dress", season: "Ramadan 2025", productName: "Zaina Kaftan", glColor: "green", savannaColor: "Army Green", size: "S", price: "1250.00", vendorCode: "SVN001ZAIS", glBarcode: "GL000001", glBarcode2: "INT100001", savannaBarcode: "6291041700001", stockMainshop: 12, stockRetailer: 4, sold: 3 },
  { category: "Dress", season: "Ramadan 2025", productName: "Zaina Kaftan", glColor: "green", savannaColor: "Army Green", size: "M", price: "1250.00", vendorCode: "SVN001ZAIM", glBarcode: "GL000002", glBarcode2: "INT100002", savannaBarcode: "6291041700002", stockMainshop: 8, stockRetailer: 2, sold: 7 },
  { category: "Dress", season: "Ramadan 2025", productName: "Zaina Kaftan", glColor: "ivory", savannaColor: "Off White", size: "S", price: "1250.00", vendorCode: "SVN001ZAOS", glBarcode: "GL000003", glBarcode2: "INT100003", savannaBarcode: "6291041700003", stockMainshop: 5, stockRetailer: 1, sold: 11 },
  { category: "Dress", season: "Ramadan 2025", productName: "Zaina Kaftan", glColor: "ivory", savannaColor: "Off White", size: "L", price: "1250.00", vendorCode: "SVN001ZAOL", glBarcode: "GL000004", glBarcode2: "INT100004", savannaBarcode: "6291041700004", stockMainshop: 0, stockRetailer: 3, sold: 14 },
  { category: "Dress", season: "BTR 2024", productName: "Nadia Slip Dress", glColor: "black", savannaColor: "Black", size: "XS", price: "780.00", vendorCode: "SVN014NADX", glBarcode: "GL000010", glBarcode2: "INT100010", savannaBarcode: "6291041700010", stockMainshop: 3, stockRetailer: 0, sold: 22 },
  { category: "Dress", season: "BTR 2024", productName: "Nadia Slip Dress", glColor: "black", savannaColor: "Black", size: "S", price: "780.00", vendorCode: "SVN014NADS", glBarcode: "GL000011", glBarcode2: "INT100011", savannaBarcode: "6291041700011", stockMainshop: 7, stockRetailer: 2, sold: 18 },
  { category: "Dress", season: "BTR 2024", productName: "Nadia Slip Dress", glColor: "pink", savannaColor: "Hot Pink", size: "M", price: "780.00", vendorCode: "SVN014NADPM", glBarcode: "GL000012", glBarcode2: "INT100012", savannaBarcode: "6291041700012", stockMainshop: 2, stockRetailer: 5, sold: 9 },

  // Capes
  { category: "Cape", season: "Eid 2025", productName: "Layla Embroidered Cape", glColor: "gold", savannaColor: "Light Gold", size: "OS", price: "2100.00", vendorCode: "SVN203LAYG", glBarcode: "GL000020", glBarcode2: "INT100020", savannaBarcode: "6291041700020", stockMainshop: 4, stockRetailer: 6, sold: 5 },
  { category: "Cape", season: "Eid 2025", productName: "Layla Embroidered Cape", glColor: "navy", savannaColor: "Navy Blue", size: "OS", price: "2100.00", vendorCode: "SVN203LAYN", glBarcode: "GL000021", glBarcode2: "INT100021", savannaBarcode: "6291041700021", stockMainshop: 1, stockRetailer: 2, sold: 8 },
  { category: "Cape", season: "Ramadan 2025", productName: "Mira Sheer Cape", glColor: "powder blue", savannaColor: "Powder Blue", size: "FS", price: "1650.00", vendorCode: "SVN211MIRB", glBarcode: "GL000022", glBarcode2: "INT100022", savannaBarcode: "6291041700022", stockMainshop: 15, stockRetailer: 4, sold: 2 },

  // Hats
  { category: "Hats", season: "Resort 2025", productName: "Sienna Wide Brim", glColor: "tan", savannaColor: "Burnt Orange", size: "OS", price: "320.00", vendorCode: "SVN307SIET", glBarcode: "GL000030", glBarcode2: "INT100030", savannaBarcode: "6291041700030", stockMainshop: 22, stockRetailer: 8, sold: 14 },
  { category: "Hats", season: "Resort 2025", productName: "Sienna Wide Brim", glColor: "white", savannaColor: "Off White", size: "OS", price: "320.00", vendorCode: "SVN307SIEW", glBarcode: "GL000031", glBarcode2: "INT100031", savannaBarcode: "6291041700031", stockMainshop: 9, stockRetailer: 3, sold: 6 },
  { category: "Hats", season: null, productName: "Classic Beret", glColor: "black", savannaColor: "Black", size: "OS", price: "180.00", vendorCode: "SVN314BERB", glBarcode: "GL000032", glBarcode2: "INT100032", savannaBarcode: "6291041700032", stockMainshop: 0, stockRetailer: 0, sold: 41 },

  // Tops
  { category: "Top", season: "Pre-Fall 2024", productName: "Hana Silk Blouse", glColor: "ivory", savannaColor: "Off White", size: "S", price: "650.00", vendorCode: "SVN420HANS", glBarcode: "GL000040", glBarcode2: "INT100040", savannaBarcode: "6291041700040", stockMainshop: 6, stockRetailer: 1, sold: 17 },
  { category: "Top", season: "Pre-Fall 2024", productName: "Hana Silk Blouse", glColor: "ivory", savannaColor: "Off White", size: "M", price: "650.00", vendorCode: "SVN420HANM", glBarcode: "GL000041", glBarcode2: "INT100041", savannaBarcode: "6291041700041", stockMainshop: 4, stockRetailer: 0, sold: 19 },
  { category: "Top", season: "Pre-Fall 2024", productName: "Hana Silk Blouse", glColor: "royal blue", savannaColor: "Royal Blue", size: "M", price: "650.00", vendorCode: "SVN420HANRM", glBarcode: "GL000042", glBarcode2: "INT100042", savannaBarcode: "6291041700042", stockMainshop: 11, stockRetailer: 4, sold: 8 },
  { category: "Top", season: "BTR 2024", productName: "Rania Knit Sweater", glColor: "charcoal", savannaColor: "Charcoal Grey", size: "L", price: "920.00", vendorCode: "SVN431RANL", glBarcode: "GL000043", glBarcode2: "INT100043", savannaBarcode: "6291041700043", stockMainshop: 2, stockRetailer: 7, sold: 12 },

  // Bottoms
  { category: "Bottom", season: "Pre-Fall 2024", productName: "Amal Wide-Leg Trouser", glColor: "black", savannaColor: "Black", size: "S", price: "850.00", vendorCode: "SVN510AMAS", glBarcode: "GL000050", glBarcode2: "INT100050", savannaBarcode: "6291041700050", stockMainshop: 7, stockRetailer: 3, sold: 15, notes: "Restock arrived 2025-04-01" },
  { category: "Bottom", season: "Pre-Fall 2024", productName: "Amal Wide-Leg Trouser", glColor: "black", savannaColor: "Black", size: "M", price: "850.00", vendorCode: "SVN510AMAM", glBarcode: "GL000051", glBarcode2: "INT100051", savannaBarcode: "6291041700051", stockMainshop: 5, stockRetailer: 2, sold: 21 },
  { category: "Bottom", season: "Resort 2025", productName: "Jana Linen Pant", glColor: "forest green", savannaColor: "Forest Green", size: "S", price: "720.00", vendorCode: "SVN522JANS", glBarcode: "GL000052", glBarcode2: "INT100052", savannaBarcode: "6291041700052", stockMainshop: 3, stockRetailer: 8, sold: 6 },
  { category: "Bottom", season: "Resort 2025", productName: "Jana Linen Pant", glColor: "mustard", savannaColor: "Mustard Yellow", size: "L", price: "720.00", vendorCode: "SVN522JANML", glBarcode: "GL000053", glBarcode2: "INT100053", savannaBarcode: "6291041700053", stockMainshop: 1, stockRetailer: 0, sold: 3 },

  // Accessories
  { category: "Belt", season: null, productName: "Brass Plate Belt", glColor: "gold", savannaColor: "Light Gold", size: "OS", price: "240.00", vendorCode: "SVN601BRAB", glBarcode: "GL000060", glBarcode2: "INT100060", savannaBarcode: "6291041700060", stockMainshop: 18, stockRetailer: 6, sold: 9 },
  { category: "Scarf", season: "BTR 2024", productName: "Mia Silk Scarf", glColor: "pink", savannaColor: "Hot Pink", size: "OS", price: "390.00", vendorCode: "SVN618MIAP", glBarcode: "GL000061", glBarcode2: "INT100061", savannaBarcode: "6291041700061", stockMainshop: 13, stockRetailer: 2, sold: 4 },
  { category: "Bag", season: "Resort 2025", productName: "Sahar Tote", glColor: "ivory", savannaColor: "Off White", size: "OS", price: "1480.00", vendorCode: "SVN622SAHW", glBarcode: "GL000062", glBarcode2: "INT100062", savannaBarcode: "6291041700062", stockMainshop: 6, stockRetailer: 1, sold: 7 },

  // Abayas
  { category: "Abaya", season: "Ramadan 2025", productName: "Yara Pleated Abaya", glColor: "black", savannaColor: "Black", size: "S", price: "1980.00", vendorCode: "SVN701YARS", glBarcode: "GL000070", glBarcode2: "INT100070", savannaBarcode: "6291041700070", stockMainshop: 9, stockRetailer: 5, sold: 11 },
  { category: "Abaya", season: "Ramadan 2025", productName: "Yara Pleated Abaya", glColor: "black", savannaColor: "Black", size: "M", price: "1980.00", vendorCode: "SVN701YARM", glBarcode: "GL000071", glBarcode2: "INT100071", savannaBarcode: "6291041700071", stockMainshop: 3, stockRetailer: 4, sold: 16 },
  { category: "Abaya", season: "Eid 2025", productName: "Yara Pleated Abaya", glColor: "burnt orange", savannaColor: "Burnt Orange", size: "S", price: "1980.00", vendorCode: "SVN701YAROS", glBarcode: "GL000072", glBarcode2: "INT100072", savannaBarcode: "6291041700072", stockMainshop: 0, stockRetailer: 1, sold: 22 },

  // Outerwear
  { category: "Outerwear", season: "BTR 2024", productName: "Reema Trench Coat", glColor: "tan", savannaColor: "Burnt Orange", size: "M", price: "2640.00", vendorCode: "SVN810REEM", glBarcode: "GL000080", glBarcode2: "INT100080", savannaBarcode: "6291041700080", stockMainshop: 4, stockRetailer: 2, sold: 5 },
  { category: "Outerwear", season: "BTR 2024", productName: "Reema Trench Coat", glColor: "navy", savannaColor: "Navy Blue", size: "L", price: "2640.00", vendorCode: "SVN810REEN", glBarcode: "GL000081", glBarcode2: "INT100081", savannaBarcode: "6291041700081", stockMainshop: 1, stockRetailer: 3, sold: 8 },
];

async function main() {
  if (!process.env.POSTGRES_URL) throw new Error("POSTGRES_URL is not set");

  const db = drizzle(sql, { schema: { products } });

  const existing = await db
    .select({ count: dsql<number>`count(*)::int` })
    .from(products);
  const count = existing[0]?.count ?? 0;
  if (count > 0) {
    console.log(`✓ ${count} products already in DB. Skipping seed.`);
    process.exit(0);
  }

  await db.insert(products).values(samples);
  console.log(`✓ Inserted ${samples.length} sample products.`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Product seed failed:", err);
  process.exit(1);
});
