# Ahlus Sunnah Wal Jamat — Maktab Management & Result Portal

A complete, production-quality Maktab Management & Result Portal built with **React**, **TypeScript**, **Vite**, **Tailwind CSS**, **Supabase (PostgreSQL + Auth + Storage + RLS)**, and **Cloudflare Pages**.

## Features Completed

- **Dashboard**: Live institutional KPIs, class-wise performance chart (Recharts), fee collection breakdown pie chart, highest eligible scorer spotlight, and quick action links.
- **Class Management**: Initially configured with 3 starter classes (`Class 1 - Qaida`, `Class 2 - Nazra`, `Class 3 - Hifz`). Add, edit, archive, and restore classes. Each class maintains separate academic results and rankings.
- **Student Management**: Auto-generated student codes (`ASWJ-YYYY-XXXX`), roll numbers, father's name, Quran memorised/studied, photograph upload (preserving original aspect ratio with `object-contain`), class transfer with automatic re-ranking, archive/restore, search, and filters.
- **Academic Session Management**: Create multiple sessions with isolated results and auto-generated 4-month attendance periods. Previous sessions are never overwritten.
- **Attendance Management**: Monthly total entry (default 4 months; add/remove/edit freely). Auto-calculates exact calendar days (handles 30-day, 31-day, and leap-year February), configurable weekly off days, holiday dates (never double-counted if falling on a weekly off), manual working-day overrides, and exact Attendance Marks out of 100.
- **Subjects & Examinations**: Manually add, edit, delete, and reorder subjects (no hardcoded subjects). Examination max mismatch warnings, absent flag support, missing mark detection, and automatic totals.
- **Fee Management**: Full/partial payments, multiple instalments, printable PDF receipts, approved institutional waivers, append-only immutable payment ledger with reversals/corrections, overpayment protection, and automatic ranking eligibility updates.
- **Eligibility-Based Merit Ranking**: Central calculation engine (`src/lib/calculations.ts`). Academic marks are **always preserved** regardless of fee status, while official class rank is strictly restricted to students with complete marks/attendance and cleared/waived fees. Supports competition (`1, 2, 2, 4`), dense (`1, 2, 2, 3`), and ordinal tie strategies.
- **Individual Result Cards & Class Results**: Professional printable A4 result cards with student photo, monthly attendance, subject breakdown, fee status, clear ineligibility notice when dues exist, PDF download, and CSV export.
- **Reports & Printing**: 8+ A4-printable report views with CSV exports.
- **Backup & Restore**: Full JSON export/import with schema validation, confirmation prompt, last-backup timestamp, and audit logs.
- **Supabase Security & Migrations**: Complete SQL schema for all 17 relational tables (`supabase/migrations/001_initial_schema.sql`), Row Level Security policies and private `student-photos` storage bucket (`supabase/migrations/002_rls_and_storage.sql`), and starter seed SQL (`supabase/seed.sql`).

## Project Structure

```text
├── public/
│   ├── favicon.svg
│   └── manifest.webmanifest    # PWA manifest
├── supabase/
│   ├── migrations/
│   │   ├── 001_initial_schema.sql
│   │   └── 002_rls_and_storage.sql
│   └── seed.sql
├── src/
│   ├── components/
│   │   ├── layout/AppLayout.tsx
│   │   └── ui/                 # Badge, Modal, StatCard, EmptyState, Toast
│   ├── context/PortalContext.tsx
│   ├── lib/
│   │   ├── calculations.ts     # Central pure calculation & ranking engine
│   │   ├── calculations.test.ts# Automated Vitest QA suite
│   │   ├── pdfExport.ts        # jsPDF result cards, class sheets, receipts
│   │   ├── seedData.ts
│   │   ├── supabase.ts
│   │   └── utils.ts
│   ├── pages/                  # All 11 portal pages
│   ├── types/database.ts
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── .env.example
├── package.json
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```

## Getting Started

```bash
pnpm install
pnpm dev
```

## Running Automated Tests

```bash
pnpm test
```

## Production Build

```bash
pnpm build
```

## Connecting Supabase (Remaining External Setup Step)

1. Create a **dedicated Supabase project** for Ahlus Sunnah Wal Jamat (do not reuse unrelated projects).
2. In Supabase **SQL Editor**, run in order:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_rls_and_storage.sql`
   - `supabase/seed.sql`
3. Copy `.env.example` to `.env` and fill in your **Project URL** and **public anon/publishable key**:
   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_ANON_KEY=your_public_anon_or_publishable_key
   ```
   > **Security**: Never place your `service_role` key in frontend code or `.env`.
4. Create your first admin user in **Supabase Auth → Users**, then insert a matching row in `public.profiles` with `role = 'super_admin'`.

## Deploying to Cloudflare Pages

1. Push this repository to GitHub/GitLab.
2. In Cloudflare Pages → **Create a project**:
   - **Build command**: `pnpm build`
   - **Build output directory**: `dist`
   - **Environment variables**: add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. SPA routing is configured natively via root `wrangler.jsonc` (`assets.not_found_handling: "single-page-application"`) without a `_redirects` file (which triggers Cloudflare `code: 100324` infinite loop checks).
