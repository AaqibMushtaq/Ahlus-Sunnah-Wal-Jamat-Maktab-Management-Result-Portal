-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — BOOTSTRAP SUPER ADMINISTRATOR
-- Run this ONLY AFTER creating your owner account in Supabase Dashboard:
--   Authentication -> Users -> Add User
--
-- Super Admin has maktab_id = NULL (umbrella access across ALL Maktabs).
-- NEVER hardcode passwords in SQL files.
-- Replace the email and full name placeholders below before running.
-- =============================================================================

INSERT INTO public.profiles (id, full_name, email, role, status, is_active, maktab_id)
SELECT
  u.id,
  'Super Administrator',              -- <-- replace with your full name
  u.email,
  'super_admin',
  'active',
  TRUE,
  NULL
FROM auth.users u
WHERE u.email = 'admin@example.com'   -- <-- replace with your real owner email
ON CONFLICT (id) DO UPDATE
SET
  role = 'super_admin',
  status = 'active',
  is_active = TRUE,
  maktab_id = NULL,
  updated_at = NOW();

-- Verify super_admin & the 3 seeded Khrew Maktabs:
SELECT id, full_name, email, role, status, is_active, maktab_id
FROM public.profiles
WHERE role = 'super_admin';

SELECT id, name, slug, area, status
FROM public.maktabs
ORDER BY name;
