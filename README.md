# SAVANNA Inventory

Internal inventory management web app for SAVANNA. Tracks ~4,500 SKUs across two
shops (in-house + GL), with role-based editing, Excel import/rollback, and a
full activity timeline.

## Tech stack

- Next.js 15 (App Router, Server Actions) on Node 20
- React 19, TypeScript, Tailwind, shadcn/ui
- Postgres (Neon / Vercel Postgres) with Drizzle ORM
- Auth.js v5 (credentials + JWT sessions)
- ExcelJS for spreadsheet import

## Local development

```bash
npm install
cp .env.example .env.local   # fill in POSTGRES_URL, AUTH_SECRET, ADMIN_*
npm run db:migrate
npm run seed                 # seeds the first admin
npm run dev
```

The app runs at <http://localhost:3000>. Log in with the seeded admin
credentials.

Useful scripts:

- `npm run typecheck` — strict TS check
- `npm run lint` — ESLint
- `npm run db:studio` — Drizzle Studio (DB browser)
- `npm run seed:products` — load sample products

## Deployment

See [`README_DEPLOYMENT.md`](./README_DEPLOYMENT.md) for the full step-by-step
guide (Vercel + Neon, env vars, post-deploy verification, rollback, ops).

## Project history

Implementation was done in phases. The original phase plans are preserved in
[`docs/`](./docs):

- Phase 1 — auth, schema, layout shell
- Phase 2 — inventory list (search, filters, sort, pagination)
- Phase 3 — quantity / full edit, optimistic UI, bulk actions
- Phase 4 — audit timeline + CSV export
- Phase 5 — Excel import with preview, confirm, and rollback
- Phase 6 — polish, accessibility, deployment
