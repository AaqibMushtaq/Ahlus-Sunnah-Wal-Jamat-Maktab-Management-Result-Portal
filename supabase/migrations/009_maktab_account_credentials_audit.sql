-- =============================================================================
-- Migration 009: Maktab Account Credential Audit Metadata (Additive & Idempotent)
-- Umbrella: Ihya-ul-Makatib Khrew
-- SECURITY:
--   - NEVER stores plaintext passwords in PostgreSQL.
--   - Only stores non-secret password-reset audit counters & timestamps.
--   - Leaves prevent_profile_privilege_escalation() strict & intact.
--   - Keeps zero privileges for anon / PUBLIC on public.profiles.
-- =============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_password_reset_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS password_reset_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_password_reset_count_nonneg'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_password_reset_count_nonneg
      CHECK (password_reset_count >= 0);
  END IF;
END $$;

REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON TABLE public.profiles TO authenticated;

COMMENT ON COLUMN public.profiles.last_password_reset_at IS
  'Timestamp of the last password reset executed by a super_admin or recovery flow.';
COMMENT ON COLUMN public.profiles.password_reset_count IS
  'Cumulative count of password resets for audit visibility (never stores password material).';
COMMENT ON COLUMN public.profiles.must_change_password IS
  'Optional flag advising the user to rotate a temporary password on next sign-in.';
