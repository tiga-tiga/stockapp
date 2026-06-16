# Deployment Guide — SAVANNA Inventory

This guide walks through deploying the app to Vercel + Neon Postgres. Assumes
you've already run `vercel link` to connect the local repo to a Vercel project
and that a Neon database exists.

---

## 1. Pre-flight checklist

Run these locally before deploying:

```bash
npm run typecheck   # must be clean
npm run build       # must succeed locally
```

If `npm run build` produces a route whose **First Load JS** exceeds 500 kB,
make a note — it's not a blocker, but flag it for follow-up.

Decide what should be in the production database:

- **Recommended for now:** keep using the existing Neon database. Your data,
  users, and audit log are already there. The production deploy will read and
  write the same DB you've been using locally.
- **Splitting later** (when you want a separate dev DB):
  1. Neon Console → your project → **Branches** → "Create branch" → name it
     `dev`.
  2. Copy the connection strings for the new `dev` branch into `.env.local`.
  3. Production stays pointed at the `main` branch — no change in Vercel.
  4. Takes ~5 minutes; safe to do after launch.

---

## 2. Set production environment variables in Vercel

In the Vercel dashboard:

1. Open your project.
2. Go to **Settings → Environment Variables**.
3. For each variable below, click **Add New**, set **Environment** to
   `Production` (and optionally `Preview`), paste the value, and save.

### Database (already set automatically)

If the Neon integration is connected, these are populated for you. Don't
touch them:

- `POSTGRES_URL`
- `POSTGRES_URL_NON_POOLING`
- `DATABASE_URL`
- `POSTGRES_USER`, `POSTGRES_HOST`, `POSTGRES_PASSWORD`, `POSTGRES_DATABASE`

### Auth (set manually)

- `AUTH_SECRET` — **must be different from your local dev value.** Generate a
  fresh one:

  ```bash
  openssl rand -base64 32
  ```

  Paste the output into Vercel. Treat it as a credential — never commit it.

- `AUTH_URL` — set to your production URL once you know it (e.g.
  `https://savanna-inventory.vercel.app`). Required by Auth.js v5 even with
  credentials-only auth. If you don't know the URL yet, deploy once, then
  come back and add this and redeploy.

### Admin seeding (optional, only for a new DB)

Only needed if production is pointed at an **empty** database with no admin
user. If you're reusing the existing DB, **skip these** — your admin is
already seeded.

- `ADMIN_EMAIL`
- `ADMIN_PASSWORD`
- `ADMIN_NAME`

After the first deploy creates the admin, you can delete these vars (they're
only read by `npm run seed`, which isn't part of the build pipeline anyway).

---

## 3. Deploy

```bash
vercel --prod
```

Or, if the GitHub integration is connected, push to `main` and Vercel will
build and deploy automatically.

The `buildCommand` in `vercel.json` runs migrations before the Next build:

```
npm run db:migrate:ci && npm run build
```

This means **every deploy applies pending migrations**. If a migration fails,
the build fails and the previous version stays live — no broken production.

---

## 4. Post-deploy smoke test (5 minutes)

Open the deployed URL and walk through:

1. Visit the root → should redirect to `/login`.
2. Sign in with admin credentials.
3. Inventory page loads with the full product list (~4,500 rows).
4. Search for a product, edit a quantity inline, save. No errors.
5. Open **Timeline** — the edit you just made should appear.
6. Open **Inventory → Import → History** — previous imports should be listed.
7. Visit `/api/health` in a new tab → `{ "ok": true, "timestamp": "..." }`.
8. Open the site on a phone (or browser devtools mobile view, 375 px width):
   - Hamburger menu opens the sidebar.
   - Inventory table scrolls horizontally with the product-name column sticky.
   - "Filters" button opens the filter sheet.

---

## 5. Day-2 operations

### Roll back a bad deploy

Vercel dashboard → **Deployments** → pick the previous good deployment →
**⋯ → Promote to Production**. Instant rollback, no rebuild.

### View logs

Vercel dashboard → **Logs** tab. Filter by route or status code. Server
Action errors and import-executor logs show up here.

### Reset a forgotten password

There's no self-serve password reset (out of scope). To reset a user's
password manually, connect to the production DB and run:

```sql
-- Replace <bcrypt-hash> with a bcrypt hash of the new password.
-- Generate one locally:
--   node -e "console.log(require('bcryptjs').hashSync('new-password', 10))"
UPDATE users
SET password_hash = '<bcrypt-hash>'
WHERE email = 'user@example.com';
```

Use Drizzle Studio (`npm run db:studio` pointed at the prod URL) or the Neon
SQL editor.

### Add a new admin

Easiest: sign in as an existing admin → **/admin/users → Add user** → set
role to `ADMIN`.

### View raw audit log

If the Timeline UI isn't enough, query `audit_log` directly via Drizzle
Studio or the Neon SQL editor. The schema is in
`lib/db/schema.ts`.

### Migrations on production

`buildCommand` runs `db:migrate:ci` automatically on every deploy. If a
migration ever fails:

1. The deploy fails — production is still on the previous version.
2. Inspect the failure in the Vercel build logs.
3. Fix locally, generate a new migration if needed (`npm run db:generate`),
   commit, push, redeploy.

---

## 6. Notes & caveats

- **Vercel Hobby plan** caps function duration at 10 seconds. Large Excel
  imports may exceed this. `vercel.json` sets `maxDuration: 60` for the
  import routes — only effective on **Pro** or above. If you're on Hobby,
  imports of large files may time out; consider splitting the file or
  upgrading.
- **Region** is set to `fra1` (Frankfurt) — closest Vercel region to Dubai
  for lowest latency.
- **CSP headers** are intentionally not set — strict CSP is risky to add
  without testing. Add post-launch once the deployed app's exact asset
  origins are known.
- **Error tracking** (Sentry, etc.) is not wired up. If you want it later, a
  good place to start is `app/(dashboard)/error.tsx` and
  `app/global-error.tsx` — both already log via the standard Next error
  boundary.
