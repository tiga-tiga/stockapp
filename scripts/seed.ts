import "dotenv/config";
import { drizzle } from "drizzle-orm/vercel-postgres";
import { sql } from "@vercel/postgres";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { users, auditLog } from "../lib/db/schema";

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim();

  if (!process.env.POSTGRES_URL) {
    throw new Error("POSTGRES_URL is not set");
  }
  if (!email || !password || !name) {
    throw new Error(
      "Seed requires ADMIN_EMAIL, ADMIN_PASSWORD, and ADMIN_NAME in .env.local",
    );
  }
  if (password.length < 8) {
    throw new Error("ADMIN_PASSWORD must be at least 8 characters");
  }

  const db = drizzle(sql, { schema: { users, auditLog } });

  const existing = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing.length > 0) {
    console.log(`✓ Admin already exists (${existing[0].email}). Nothing to do.`);
    process.exit(0);
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const [created] = await db
    .insert(users)
    .values({ email, passwordHash, name, role: "ADMIN" })
    .returning({ id: users.id, email: users.email });

  await db.insert(auditLog).values({
    userId: created.id,
    userEmailSnapshot: created.email,
    actionType: "USER_CREATED",
    entityType: "user",
    entityId: created.id,
    metadata: { source: "seed", role: "ADMIN" },
  });

  console.log(`✓ Created admin user: ${created.email}`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
