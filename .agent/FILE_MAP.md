# File-to-Role Reviewer Map

Maps every repository area in **Ihya-ul-Makatib Khrew — Maktab Management & Result Portal** to its primary and secondary free Markdown tech-role reviewers under `.agent/roles/`.

## Role Directory
- `auth-rls-reviewer`: `.agent/roles/auth-rls-reviewer.md` (Security & Database Engineer)
- `state-ranking-reviewer`: `.agent/roles/state-ranking-reviewer.md` (Backend / Domain Logic Engineer)
- `ui-mobile-reviewer`: `.agent/roles/ui-mobile-reviewer.md` (Frontend & Mobile UX Engineer)
- `release-gatekeeper`: `.agent/roles/release-gatekeeper.md` (Release & Platform Engineer)

---

## Path / Glob Mapping Table

| Path / Glob | Primary Reviewer | Secondary Reviewer | Why |
| --- | --- | --- | --- |
| `supabase/migrations/*.sql` | `auth-rls-reviewer` | `state-ranking-reviewer` | Tenant RLS policies, `audit_logs` triggers, views (`v_class_merit_rankings`, `v_student_fee_balances`), append-only protections |
| `supabase/functions/**` | `auth-rls-reviewer` | `release-gatekeeper` | Caller-JWT `profiles` mutations, `super_admin` auth checks, Deno/Edge deployment safety |
| `supabase/verify_rls.sql`, `supabase/bootstrap_admin.sql`, `supabase/seed.sql` | `auth-rls-reviewer` | — | RLS regression verification, idempotent owner promotion, seed constraints |
| `src/lib/supabase.ts`, `src/lib/supabaseConfig.test.ts` | `auth-rls-reviewer` | `release-gatekeeper` | Env key validation, placeholder/secret-key rejection, `VITE_*` configuration |
| `src/components/auth/**`, `src/lib/routeGuards.ts`, `src/lib/routeGuards.test.ts` | `auth-rls-reviewer` | `ui-mobile-reviewer` | Login/approval gating, `maktab_admin` redirect guards, responsive `AccessRestricted` UX |
| `src/context/PortalContext.tsx` | `state-ranking-reviewer` | `auth-rls-reviewer` | Strict Live Mode vs Demo persistence, synchronous `maktab_id` locking, rollback handling, `liveSync` wiring |
| `src/lib/supabaseService.ts`, `src/lib/liveSync.ts`, `src/lib/supabaseService*.test.ts`, `src/lib/liveSync.test.ts` | `state-ranking-reviewer` | `auth-rls-reviewer` | Scoped PostgREST reads/writes, `audit_logs` `maktab_id` forwarding, server ranking refreshes |
| `src/lib/calculations.ts`, `src/lib/maktabModel.ts`, `src/lib/feeMode.ts`, `src/lib/*.test.ts` | `state-ranking-reviewer` | — | 300-mark exam totals, grade/merit eligibility, inclusive fee month math, `Asia/Kolkata` auto-collect |
| `src/lib/backup.ts`, `src/lib/backup.test.ts`, `src/lib/pdfExport.ts`, `src/lib/seedData.ts`, `src/lib/utils.ts` | `state-ranking-reviewer` | `auth-rls-reviewer` | Scoped JSON export/restore, photo deduplication, PDF generation, ID/code helpers |
| `src/types/database.ts` | `state-ranking-reviewer` | `auth-rls-reviewer` | Type alignment between SQL tables/views and TypeScript domain models |
| `src/App.tsx`, `src/main.tsx`, `src/index.css`, `tailwind.config.js`, `index.html` | `ui-mobile-reviewer` | `auth-rls-reviewer` | Route guards, `/dashboard` & `/super-admin` wiring, global styles, `@media print` safety |
| `src/components/layout/AppLayout.tsx`, `src/components/ui/**` | `ui-mobile-reviewer` | `state-ranking-reviewer` | Mobile drawer/header compactness, non-overlapping `ToastContainer`, clean institutional footer & `Sign Out` |
| `src/pages/SuperAdminPage.tsx` | `auth-rls-reviewer` | `ui-mobile-reviewer` | Cross-Maktab super-admin controls, account credential management, tenant access barriers |
| `src/pages/SettingsPage.tsx` | `ui-mobile-reviewer` | `state-ranking-reviewer` | Self-password clarity, backup UI, session management, hiding diagnostics from UI |
| `src/pages/DashboardPage.tsx`, `ClassesPage.tsx`, `ClassDetailPage.tsx`, `StudentsPage.tsx`, `StudentProfilePage.tsx`, `AttendancePage.tsx`, `SubjectsExamsPage.tsx`, `FeesPage.tsx`, `ExpensesPage.tsx`, `ResultsPage.tsx`, `StudentResultPage.tsx`, `MeritListPage.tsx`, `ReportsPage.tsx` | `ui-mobile-reviewer` | `state-ranking-reviewer` | Mobile card/table layout, A4 printable result cards, live UI binding to central calculation state |
| `wrangler.jsonc`, `vite.config.ts`, `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `postcss.config.js`, `public/**` | `release-gatekeeper` | `ui-mobile-reviewer` | Workers Static Assets (`dist/`), zero `_redirects`, build/test scripts, PWA assets |
| `.gitignore`, `.env.example`, `README.md`, `docs/**` | `release-gatekeeper` | `auth-rls-reviewer` | Secret hygiene, placeholder env templates, Cloudflare & Supabase deployment instructions |
| `.agent/**` | `release-gatekeeper` | — | Repo-resident role checklists and file map (must never copy into `dist/`) |

---

## How to Invoke Reviewers in Antigravity (Per PR or Turn)

1. **Identify touched files**: Run `git status -s` or `git diff --name-only` and match every changed path against the table above.
2. **Load only the matching role files**:
   - Read the primary reviewer markdown file(s) under `.agent/roles/` (and secondary reviewer if touching auth, RLS, `PortalContext.tsx`, or deployment config).
   - For multi-area PRs, you can delegate parallel read-only checks to `research` subagents using the exact role markdown file as their review rubric, then fix any reported issues before committing.
3. **Quick prompt examples in chat**:
   - *"Review my staged changes using `@.agent/roles/auth-rls-reviewer.md` and `@.agent/roles/ui-mobile-reviewer.md`."*
   - *"Run the `@.agent/roles/release-gatekeeper.md` checklist on the current branch before I deploy."*
   - *"Check `src/lib/feeMode.ts` and `src/context/PortalContext.tsx` against `@.agent/roles/state-ranking-reviewer.md`."*
4. **Final Gate**: Always finish with `release-gatekeeper` (`npm test`, `npm run build`, `dist/_redirects` absent, `.agent/` absent from `dist/`, secret scan clean) before pushing.
