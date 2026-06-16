# SAVANNA Inventory — Phase 1 Setup

Foundation layer: authentication, user management, audit log table, and the protected dashboard shell. **Inventory features land in Phase 2.**

---

## 1. Create the Vercel Postgres database

1. Push this repo to GitHub and import the project at <https://vercel.com/new>.
2. In the Vercel dashboard, open the project → **Storage** tab → **Create Database** → **Postgres** (Neon-backed).
3. Connect it to your project; Vercel auto-injects connection env vars in production.
4. From the Storage tab, copy `POSTGRES_URL` for local use.

Docs: <https://vercel.com/docs/storage/vercel-postgres>

> Note: Vercel's Postgres integration now provisions a Neon database under the hood and ships `@neondatabase/serverless`. This project uses the `@vercel/postgres` SDK as requested in the brief — it still works against the same connection string. If you'd rather move to the Neon SDK later, only `lib/db/index.ts` and `scripts/migrate.ts` need updating.

---

## 2. Configure environment variables

Copy `.env.example` to `.env.local` and fill it in:

```bash
cp .env.example .env.local
```

```dotenv
# From Vercel Storage tab
POSTGRES_URL="postgres://...?sslmode=require"

# Generate with: openssl rand -base64 32
AUTH_SECRET="..."

# Used once by the seed script
ADMIN_EMAIL="you@savanna.local"
ADMIN_PASSWORD="at-least-8-chars"
ADMIN_NAME="Your Name"
```

---

## 3. Install, migrate, seed, run

```bash
npm install
npm run db:generate    # creates SQL migrations from lib/db/schema.ts
npm run db:migrate     # applies them to your Postgres
npm run seed           # creates the first ADMIN user (idempotent)
npm run dev            # http://localhost:3000
```

Sign in at <http://localhost:3000/login> using the admin credentials you set.

Useful extras:

- `npm run db:studio` — Drizzle Studio for browsing the database
- `npm run typecheck` — TypeScript without emitting

---

## 4. Deploy to Vercel

1. Push to GitHub; Vercel auto-detects Next.js — no overrides needed.
2. In Vercel project **Settings → Environment Variables**, set (Production & Preview):
   - `POSTGRES_URL` (auto-populated if you used Vercel's Postgres integration)
   - `AUTH_SECRET` (same value across environments, or a fresh one per env)
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` (only used by the one-off seed)
3. Build command: default (`next build`). Output: default.
4. After the first deploy, run the migration + seed against production once:
   - Locally with `POSTGRES_URL` pointed at production: `npm run db:migrate && npm run seed`
   - Or via Vercel CLI: `vercel env pull .env.production.local && npm run db:migrate && npm run seed`

---

## What's included in Phase 1

| Feature | Path |
| --- | --- |
| Login + bcrypt + session JWT (7d) | `/login`, `lib/auth.ts` |
| Dashboard placeholder + sidebar | `/dashboard` |
| Admin user management (list / create / edit / soft-disable) | `/admin/users` |
| Audit log table (used in full from Phase 3) | `lib/db/schema.ts` |
| Route protection + role gate | `middleware.ts` (edge), `lib/auth.config.ts` |
| 403 page for non-admin hitting `/admin/*` | `/forbidden` |

### Design decisions worth knowing

- **Split auth config.** `lib/auth.config.ts` is edge-safe and used by middleware; `lib/auth.ts` adds the bcrypt-backed Credentials provider for the Node runtime. Standard Auth.js v5 pattern.
- **Soft delete only.** Deleting a user sets `is_active = false`. The row stays so its audit history remains attached. Emails are unique, so a disabled user's email cannot be re-used — re-enable instead.
- **Self-protection guards** in `app/(dashboard)/admin/users/actions.ts`: an admin cannot demote themselves or disable their own account (prevents lockout).
- **Transactions** wrap every mutation that writes both a user change and an audit entry, so they commit (or fail) together.
- **All authorisation re-checked server-side** in actions — the sidebar's "Users" link is a UX cue, never a security boundary.

---

## What's intentionally NOT here

- ❌ Products / inventory — Phase 2
- ❌ Quantity-edit UI — Phase 3
- ❌ Timeline page — Phase 4 (audit_log table exists, no UI yet)
- ❌ Excel import / export — Phase 5

---

## Troubleshooting

- **`POSTGRES_URL` undefined during `db:generate`** — `drizzle-kit` loads `.env.local` via the `dotenv` import at the top of `drizzle.config.ts`. Confirm the file exists and the var is set.
- **`Error: SASL: SCRAM-SERVER-FINAL-MESSAGE`** when migrating — the connection string is wrong or missing `?sslmode=require`.
- **Locked out of admin** — re-run `npm run seed` with a different `ADMIN_EMAIL`; the script is idempotent and will create a second admin if one with that email doesn't exist yet. If you locked the only admin (e.g. set their status to disabled via SQL), update the row directly: `UPDATE users SET is_active = true WHERE email = '...';`
