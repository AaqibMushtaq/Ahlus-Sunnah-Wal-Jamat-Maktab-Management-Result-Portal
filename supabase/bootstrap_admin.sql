-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — BOOTSTRAP SUPER ADMINISTRATOR
-- Run this ONLY AFTER creating your owner account in Supabase Dashboard:
--   Authentication -> Users -> Add User
--
-- IMPORTANT:
--   Edit the placeholder email and full name DIRECTLY in Supabase SQL Editor.
--   Do NOT commit your real owner email or any passwords to Git!
--
-- WHY THIS TRANSACTION IS SAFE:
--   `trg_profiles_prevent_escalation` blocks ANY UPDATE where `auth.uid()` is NULL
--   (including SQL Editor), and we NEVER weaken that trigger with `current_user`.
--   Instead, this single atomic transaction validates the user exists, disables
--   ONLY the trigger(s) bound to `prevent_profile_privilege_escalation()`,
--   promotes the owner to `super_admin`, and immediately re-enables the trigger(s)
--   before COMMIT. If anything fails, Postgres rolls back everything automatically.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_owner_email TEXT := 'REPLACE_WITH_OWNER_EMAIL@example.com'; -- <-- edit in SQL Editor only
  v_owner_name  TEXT := 'Super Administrator';                  -- <-- edit in SQL Editor only
  v_user_id     UUID;
  v_trig        RECORD;
  v_disabled    TEXT[] := ARRAY[]::TEXT[];
  v_trig_name   TEXT;
BEGIN
  -- 1. Verify target owner user exists in auth.users before touching any trigger
  SELECT id INTO v_user_id
  FROM auth.users
  WHERE lower(email) = lower(v_owner_email)
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Owner user "%" not found in auth.users. Create the user in Authentication -> Users first.', v_owner_email;
  END IF;

  -- 2. Dynamically disable ONLY non-internal trigger(s) calling prevent_profile_privilege_escalation()
  FOR v_trig IN
    SELECT t.tgname
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = 'public'
      AND c.relname = 'profiles'
      AND p.proname = 'prevent_profile_privilege_escalation'
      AND NOT t.tgisinternal
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DISABLE TRIGGER %I', v_trig.tgname);
    v_disabled := array_append(v_disabled, v_trig.tgname);
  END LOOP;

  -- 3. Promote owner idempotently to umbrella super_admin (maktab_id = NULL)
  INSERT INTO public.profiles (id, full_name, email, role, status, is_active, maktab_id, updated_at)
  SELECT
    u.id,
    v_owner_name,
    u.email,
    'super_admin',
    'active',
    TRUE,
    NULL,
    NOW()
  FROM auth.users u
  WHERE u.id = v_user_id
  ON CONFLICT (id) DO UPDATE
  SET
    full_name  = EXCLUDED.full_name,
    role       = 'super_admin',
    status     = 'active',
    is_active  = TRUE,
    maktab_id  = NULL,
    updated_at = NOW();

  -- 4. Immediately re-enable the exact trigger(s) we disabled
  FOREACH v_trig_name IN ARRAY v_disabled
  LOOP
    EXECUTE format('ALTER TABLE public.profiles ENABLE TRIGGER %I', v_trig_name);
  END LOOP;

  RAISE NOTICE 'SUCCESS: Promoted % (%) to super_admin and re-enabled % trigger(s).',
    v_owner_email, v_user_id, COALESCE(array_length(v_disabled, 1), 0);
END $$;

COMMIT;

-- =============================================================================
-- POST-BOOTSTRAP VERIFICATION (run together or highlight each SELECT individually)
-- =============================================================================

-- A. Confirm super_admin profile
SELECT id, full_name, email, role, status, is_active, maktab_id, updated_at
FROM public.profiles
WHERE role = 'super_admin';

-- B. Confirm the 3 seeded active Khrew Maktabs
SELECT id, name, slug, area, status
FROM public.maktabs
ORDER BY name;

-- C. Confirm privilege-escalation trigger(s) are ENABLED (expect tgenabled = 'O')
SELECT t.tgname AS trigger_name, c.relname AS table_name, t.tgenabled
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public'
  AND c.relname = 'profiles'
  AND p.proname = 'prevent_profile_privilege_escalation'
  AND NOT t.tgisinternal;
