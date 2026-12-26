# Live Supabase Verification & Deployment Guide

> Use **test student records only** during verification. Never use real Maktab children's data until every check below passes.

## 1. Confirm Dedicated Supabase Project & Apply Migrations
1. Confirm the Supabase project ref belongs to your dedicated **Ahlus Sunnah Wal Jamat Maktab** project (and NOT `7TIME`).
2. In **Supabase Dashboard → SQL Editor**, execute in exact order:
   1. `supabase/migrations/001_initial_schema.sql`
   2. `supabase/migrations/002_rls_and_storage.sql`
   3. `supabase/migrations/003_security_and_ranking_hardening.sql`
   4. Review `supabase/seed.sql` (starter settings, 3 starter classes, 1 academic session — no student records) and run if appropriate for production.
3. Run `supabase/verify_rls.sql` and confirm:
   - Every public table has `rowsecurity = true`.
   - `student-photos` bucket has `public = false`.
   - Views `v_student_fee_balances` and `v_class_merit_rankings` use `security_invoker = true`.
   - Triggers exist on `fee_payments`, `audit_logs`, and `profiles`.
   - `anon` has **0** table grants on `public`.

## 2. Authentication & Admin Bootstrap
1. In **Authentication → Sign In / Providers**, **disable open public signups**.
2. Create your first admin account under **Authentication → Users → Add User**.
3. Open `supabase/bootstrap_admin.sql`, replace the email/full name placeholders, and execute it in SQL Editor.
4. **After** running `bootstrap_admin.sql`, run `supabase/verify_rls.sql` (includes simulated `SET LOCAL ROLE anon` and `authenticated` checks inside rolled-back transactions).

## 3. Environment Setup (Local `.env`)
Copy `.env.example` to `.env` (gitignored) and enter your confirmed project values:
```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```
Never put `service_role` keys or database passwords in `.env` or frontend code.

## 4. 12-Item Live Testing Checklist (Test Students Only)
1. **Unauthenticated access blocked**: Verify anonymous API request to `/rest/v1/students` and `/storage/v1/object/student-photos/...` returns empty/401/403.
2. **Ordinary user blocked**: Non-admin user cannot modify fees, waivers, settings, classes, or promote their own `profiles.role` to `super_admin`.
3. **Admin sign-in / session restore**: Sign in, refresh page, confirm session persists; sign out clears session cleanly.
4. **Academic session & class CRUD**: Create a test session & class; refresh browser; confirm persisted in Postgres.
5. **Student CRUD & private photo upload**: Add a test student with a JPG/PNG photo; confirm stored in private `student-photos` bucket and rendered via signed URL (no public URL).
6. **Attendance calculation**: Enter 4 monthly totals, add a holiday & weekly off day, confirm exact working days and Attendance Marks `/100`.
7. **Subjects & marks**: Add subjects totaling 200, enter marks, verify mismatch warning appears when sum differs.
8. **Fee ledger immutability**: Record a partial payment; verify SQL `UPDATE` and `DELETE` on `fee_payments` are rejected by trigger.
9. **Automatic merit promotion**: With 2 test students (highest scorer having dues), confirm highest scorer is **excluded from rank** while keeping actual marks; record final payment clearing dues; confirm Merit List immediately promotes them to **1st**.
10. **Cross-device sync**: Open the portal on a second browser/device, sign in, and confirm identical records and rankings load from Supabase.
11. **Backup & restore drill**: Export V2 backup JSON (with photo), confirm checksum validates in **Settings → Backup & Restore**.
12. **All 11 pages & A4 print views**: Inspect Dashboard, Classes, Students, Attendance, Subjects & Exams, Fee Management, Results, Individual Result Card (print preview), Merit List, Reports (print preview), and Settings.

## 5. Cloudflare Workers & Pages Deployment Settings
- **Framework preset (Cloudflare Pages)**: `Vite` (or `None` for static `dist` upload)
- **Build command**: `pnpm run build` (or `npm run build`, which runs `tsc -b && vite build`)
- **Build output directory**: `dist`
- **Deploy command (if using Cloudflare Workers Builds / Wrangler)**: `npx wrangler deploy` (uses root `wrangler.jsonc` static asset config for `./dist`, avoiding Vite Worker auto-setup), or `npx wrangler deploy --assets=./dist`
- **Environment variables (Build & Runtime)**: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (or `VITE_SUPABASE_PUBLISHABLE_KEY` as fallback). Never put `service_role`, `sb_secret_`, or admin credentials in frontend/Cloudflare build env vars.
- **SPA Routing**: Configured natively via root `wrangler.jsonc` (`assets.not_found_handling: "single-page-application"`) for Workers Builds (and Cloudflare Pages automatic root `index.html` fallback with no `_redirects` file, avoiding Cloudflare `code: 100324` infinite-loop validation errors) so nested routes (`/super-admin`, `/classes`, `/students`, `/settings`, and printable result URLs) never return 404 on direct refresh.

## 6. Operational Reminders
- **Free-tier inactivity pausing**: Supabase Free projects pause after ~7 days of inactivity. Schedule a weekly health check or upgrade to Pro before full production use.
- **Key rotation**: If any key is accidentally pasted into a tracked file or shared channel, rotate/regenerate it immediately in Supabase Dashboard.
