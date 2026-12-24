-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB RLS & ISOLATION VERIFICATION
-- Run in Supabase SQL Editor AFTER:
--   001 -> 002 -> 003 -> 004_multi_maktab_ihya_ul_makatib.sql -> bootstrap_admin.sql
-- =============================================================================

-- 1. Confirm RLS is enabled on EVERY public table (expect 0 rows with rowsecurity = false)
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 2. Confirm the 3 Khrew Maktabs exist and are active
SELECT name, slug, area, status FROM public.maktabs ORDER BY name;

-- 3. Confirm student-photos bucket is PRIVATE (expect public = false)
SELECT id, name, public, file_size_limit
FROM storage.buckets
WHERE id = 'student-photos';

-- 4. Confirm append-only & privilege-escalation triggers exist AND are enabled (tgenabled = 'O')
SELECT c.relname AS table_name, t.tgname AS trigger_name, t.tgenabled
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('fee_payments', 'audit_logs', 'profiles', 'maktabs')
  AND NOT t.tgisinternal
ORDER BY c.relname, t.tgname;

-- 5. Simulate ANON role (expect insufficient_privilege on students, and active list RPC works)
BEGIN;
  SET LOCAL ROLE anon;
  DO $$
  DECLARE
    v_maktab_count INTEGER;
  BEGIN
    BEGIN
      PERFORM 1 FROM public.students LIMIT 1;
      RAISE EXCEPTION 'FAIL: anon was able to read public.students!';
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'PASS: anon blocked from reading public.students.';
    END;

    SELECT COUNT(*) INTO v_maktab_count FROM public.list_active_maktabs_for_signup();
    RAISE NOTICE 'PASS: anon signup dropdown sees % active Maktabs (no private data).', v_maktab_count;
  END $$;
ROLLBACK;

-- 6. Simulate PENDING / UNKNOWN authenticated user (expect 0 rows on students)
BEGIN;
  SET LOCAL ROLE authenticated;
  SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
  DO $$
  DECLARE
    v_count INTEGER;
  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.students;
    IF v_count > 0 THEN
      RAISE EXCEPTION 'FAIL: pending/unknown user saw % student rows!', v_count;
    ELSE
      RAISE NOTICE 'PASS: pending/unknown user sees 0 student rows.';
    END IF;
  END $$;
ROLLBACK;

-- 7. Confirm anon has ZERO direct table grants on public schema (expect 0 rows)
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee = 'anon';

-- 8. Confirm 005 views have security_invoker = true
SELECT relname, reloptions
FROM pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relkind = 'v'
  AND relname IN (
    'v_maktab_overview_stats',
    'v_student_fee_balances',
    'v_class_merit_rankings',
    'v_student_exam_summary',
    'v_monthly_finance_summary'
  )
ORDER BY relname;

-- 9. Confirm 005 tables have RLS enabled
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN ('class_syllabi', 'exams', 'exam_results', 'expenses')
ORDER BY tablename;

-- 10. Confirm 006 columns & trigger exist on students and fee_payments
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'students' AND column_name IN ('fee_payment_mode', 'auto_start_month', 'fee_pending_from_date', 'fee_pending_till_date', 'legacy_arrears_amount'))
    OR (table_name = 'fee_payments' AND column_name IN ('covered_from_date', 'covered_till_date', 'fee_month', 'entry_source'))
  )
ORDER BY table_name, column_name;

-- 11. Confirm 007 columns & server trigger exist on exam_results
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'exam_results'
  AND column_name IN (
    'exam_date', 'exam_status', 'period_from_date', 'period_till_date',
    'attendance_present_days', 'attendance_working_days',
    'attendance_sundays_count', 'attendance_months_breakdown'
  )
ORDER BY column_name;
