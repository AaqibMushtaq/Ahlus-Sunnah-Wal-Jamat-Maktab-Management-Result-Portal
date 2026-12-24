-- =============================================================================
-- AHLUS SUNNAH WAL JAMAT — RLS & SECURITY VERIFICATION QUERIES
-- Run in Supabase SQL Editor AFTER:
--   001_initial_schema.sql -> 002_rls_and_storage.sql -> 003_security_and_ranking_hardening.sql
--   -> bootstrap_admin.sql
-- =============================================================================

-- 1. Confirm RLS is enabled on EVERY public table (expect 0 rows with rowsecurity = false)
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 2. Confirm student-photos bucket is PRIVATE (expect public = false)
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id = 'student-photos';

-- 3. Confirm views use security_invoker = true
SELECT relname, reloptions
FROM pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relkind = 'v'
ORDER BY relname;

-- 4. Confirm append-only triggers exist on fee_payments and audit_logs
SELECT event_object_table AS table_name, trigger_name, event_manipulation
FROM information_schema.triggers
WHERE trigger_schema = 'public'
  AND event_object_table IN ('fee_payments', 'audit_logs', 'profiles')
ORDER BY event_object_table, trigger_name;

-- 5. Confirm anon role has NO table privileges on public tables (expect 0 rows)
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee = 'anon';

-- 6. Simulate ANON role (expect permission denied / error on SELECT)
BEGIN;
  SET LOCAL ROLE anon;
  DO $$
  BEGIN
    BEGIN
      PERFORM 1 FROM public.students LIMIT 1;
      RAISE EXCEPTION 'FAIL: anon was able to read public.students!';
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'PASS: anon blocked from reading public.students.';
    END;
  END $$;
ROLLBACK;

-- 7. Simulate AUTHENTICATED non-admin user (expect 0 rows without matching profile)
BEGIN;
  SET LOCAL ROLE authenticated;
  SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
  DO $$
  DECLARE
    v_count INTEGER;
  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.students;
    IF v_count > 0 THEN
      RAISE EXCEPTION 'FAIL: unknown authenticated user saw % student rows!', v_count;
    ELSE
      RAISE NOTICE 'PASS: unknown authenticated user sees 0 student rows.';
    END IF;
  END $$;
ROLLBACK;

-- 8. List all RLS policies across public and storage.objects
SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
ORDER BY schemaname, tablename, policyname;
