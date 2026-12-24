-- =============================================================================
-- AHLUS SUNNAH WAL JAMAT — BOOTSTRAP FIRST ADMINISTRATOR
-- Run this ONLY AFTER creating your admin user in Supabase Dashboard:
--   Authentication -> Users -> Add User (disable public signups first!)
--
-- NEVER hardcode passwords in SQL files.
-- Replace the email and full name placeholders below before running.
-- =============================================================================

INSERT INTO public.profiles (id, full_name, email, role, is_active)
SELECT
  u.id,
  'Maktab Administrator',             -- <-- replace with your full name
  u.email,
  'super_admin',
  TRUE
FROM auth.users u
WHERE u.email = 'admin@example.com'   -- <-- replace with your real admin email
ON CONFLICT (id) DO UPDATE
SET
  role = 'super_admin',
  is_active = TRUE,
  updated_at = NOW();

-- Verify the profile was created:
SELECT id, full_name, email, role, is_active, created_at
FROM public.profiles
WHERE role = 'super_admin';
