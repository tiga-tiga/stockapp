import "dotenv/config";
import { drizzle } from "drizzle-orm/vercel-postgres";
import { sql } from "@vercel/postgres";
import { migrate } from "drizzle-orm/vercel-postgres/migrator";

async function main() {
  if (!process.env.POSTGRES_URL) {
    throw new Error("POSTGRES_URL is not set");
  }
  const db = drizzle(sql);

  // Required by the products.product_name trigram GIN index.
  // Safe to run on every migrate — IF NOT EXISTS is idempotent.
  console.log("Ensuring pg_trgm extension...");
  await sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`;

  console.log("Running migrations...");
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("Migrations complete.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
