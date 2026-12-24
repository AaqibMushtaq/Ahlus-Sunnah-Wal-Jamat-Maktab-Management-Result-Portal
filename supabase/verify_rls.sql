-- =============================================================================
-- AHLUS SUNNAH WAL JAMAT — RLS & SECURITY VERIFICATION QUERIES
-- Run in Supabase SQL Editor after applying 001 -> 002 -> 003.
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

-- 6. List all RLS policies across public and storage.objects
SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
ORDER BY schemaname, tablename, policyname;
