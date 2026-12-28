# Auth & RLS Reviewer (Security & Database Engineer)

Use this zero-cost checklist when reviewing authentication, multi-Maktab isolation, PostgreSQL migrations, RLS policies, Edge Functions, or client credential handling for **Ihya-ul-Makatib Khrew**.

## Primary Scope
- `supabase/migrations/*.sql` (never alter executed `001`–`009`; add new idempotent migrations cleanly)
- `supabase/functions/manage-maktab-account/index.ts`
- `supabase/verify_rls.sql`, `supabase/bootstrap_admin.sql`
- `src/lib/supabase.ts`, `src/components/auth/*`, `src/lib/routeGuards.ts`

## Review Checklist

1. **Multi-Maktab Tenant Isolation (`maktab_id`)**
   - Every tenant-owned table enforces RLS via `public.can_access_maktab(maktab_id)` / `public.is_maktab_admin_for(maktab_id)` and rejects cross-Maktab foreign keys via triggers.
   - `maktab_admin` (`role = 'maktab_admin'`) cannot read, list, insert, update, archive, or export records belonging to any other Maktab (`Ahlus Sunnat Wal Jamat Lone Masjid`, `Ahlus Sunnat Wal Jamat Sabir Shah Masjid`, `Maktab e Bilal (RA)`, or future Maktabs).
   - Views explicitly apply `WITH (security_invoker = true)` and `REVOKE ALL ... FROM PUBLIC, anon, authenticated; GRANT SELECT ... TO authenticated;`.

2. **`audit_logs` & `fee_payments` Append-Only Integrity**
   - Client audit writes (`insertAuditLogSupabase` in `src/lib/supabaseService.ts`, `src/lib/liveSync.ts`, `src/context/PortalContext.tsx`) pass a valid `maktab_id` UUID when scoped to a Maktab.
   - Server trigger `fill_audit_log_context()` (`010_audit_logs_maktab_default_and_rls.sql`) defaults `actor_id` and non-`super_admin` `maktab_id` before RLS `WITH CHECK`, ensuring `maktab_admin` enrollment and fee mutations never fail with `new row violates row-level security policy for table "audit_logs"`.
   - Confirm `trg_audit_logs_append_only` and `trg_fee_payments_append_only` remain intact (zero `UPDATE` or `DELETE`).

3. **`public.profiles` & Edge Function Guardrails**
   - `prevent_profile_privilege_escalation()` remains active (`is_super_admin()` required for role/status/maktab changes); `manage-maktab-account` uses a caller-JWT-scoped client for `public.profiles` mutations and keeps elevated auth admin calls strictly server-side after validating JWT + `role = 'super_admin' && status = 'active'`.
   - Plaintext passwords are never stored in Postgres, `audit_logs`, or `localStorage`.
   - Non-`super_admin` users cannot open `/super-admin` (`ProtectedRoute`, `resolvePostLoginRoute`, `AccessRestricted`).

4. **Private Storage & Signed URLs**
   - `student-photos` bucket stays private (`public = FALSE`), paths are scoped strictly to `{maktab_id}/{student_id}/...`, and images load via short-lived signed URLs (`getStudentPhotoSignedUrl`) rather than public URLs.

5. **Zero Exposed Secrets**
   - Confirm zero `service_role`, database passwords, personal tokens, or secret keys exist in `src/`, `VITE_*` variables, `.env.example`, or committed Git files, and verify `src/lib/supabase.ts` (`evaluateSupabaseEnv`) rejects unsafe keys and placeholders.

## Sign-Off Output Format
- **Status**: `PASS` | `CHANGES REQUIRED`
- **Checked Paths**: list exact reviewed files
- **Findings**: severity (`Critical` / `High` / `Medium` / `Low`), file + line, impact, and minimal fix
