-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 004: Multi-Tenant Maktabs, Self-Signup Approval Gate & Strict RLS
-- Additive and idempotent: safe to run after 001 -> 002 -> 003.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. MAKTABS TABLE (Umbrella: Ihya-ul-Makatib Khrew)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.maktabs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  area TEXT,
  contact_phone TEXT,
  head_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_maktabs_updated_at ON public.maktabs;
CREATE TRIGGER trg_maktabs_updated_at
  BEFORE UPDATE ON public.maktabs
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Seed the 3 Khrew Maktabs (active by default, idempotent)
INSERT INTO public.maktabs (name, slug, area, status, approved_at)
VALUES
  ('Ahlus Sunnat Wal Jamat Lone Masjid', 'lone-masjid', 'Khrew', 'active', NOW()),
  ('Ahlus Sunnat Wal Jamat Sabir Shah Masjid', 'sabir-shah-masjid', 'Khrew', 'active', NOW()),
  ('Maktab e Bilal (RA)', 'maktab-e-bilal-ra', 'Khrew', 'active', NOW())
ON CONFLICT (slug) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. UPGRADE PROFILES FOR MULTI-MAKTAB ROLES & APPROVAL GATE
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS requested_maktab_name TEXT,
  ADD COLUMN IF NOT EXISTS requested_maktab_id UUID REFERENCES public.maktabs(id) ON DELETE SET NULL;

-- Ensure role & status check constraints support multi-Maktab roles cleanly
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('super_admin', 'maktab_admin', 'admin', 'staff', 'teacher', 'accountant'));

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_status_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_status_check
  CHECK (status IN ('pending', 'active', 'suspended'));

-- -----------------------------------------------------------------------------
-- 3. MULTI-TENANT SECURITY HELPER FUNCTIONS (SECURITY DEFINER + search_path)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND role = 'super_admin'
      AND status = 'active'
      AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_maktab_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.maktab_id
  FROM public.profiles p
  JOIN public.maktabs m ON m.id = p.maktab_id
  WHERE p.id = (SELECT auth.uid())
    AND p.status = 'active'
    AND p.is_active = TRUE
    AND p.role <> 'super_admin'
    AND m.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.can_access_maktab(target_maktab_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin()
    OR (
      target_maktab_id IS NOT NULL
      AND target_maktab_id = public.current_user_maktab_id()
    );
$$;

CREATE OR REPLACE FUNCTION public.is_maktab_admin_for(target_maktab_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.maktabs m ON m.id = p.maktab_id
      WHERE p.id = (SELECT auth.uid())
        AND p.status = 'active'
        AND p.is_active = TRUE
        AND p.role IN ('maktab_admin', 'admin')
        AND p.maktab_id = target_maktab_id
        AND m.status = 'active'
    );
$$;

-- Safe anon-callable RPC returning ONLY active Maktab IDs & names for the Sign-Up dropdown.
-- Exposes NO student, fee, attendance, or staff data.
CREATE OR REPLACE FUNCTION public.list_active_maktabs_for_signup()
RETURNS TABLE (id UUID, name TEXT, slug TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id, m.name, m.slug
  FROM public.maktabs m
  WHERE m.status = 'active'
  ORDER BY m.name ASC;
$$;

REVOKE ALL ON FUNCTION public.list_active_maktabs_for_signup() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_active_maktabs_for_signup() TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. SELF-SIGNUP TRIGGER (Strictly enforces pending status & blocks role spoofing)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_req_maktab_name TEXT;
  v_req_maktab_id UUID;
  v_slug TEXT;
  v_new_maktab_id UUID;
BEGIN
  v_full_name := COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1));
  v_req_maktab_name := NULLIF(TRIM(NEW.raw_user_meta_data->>'requested_maktab_name'), '');

  BEGIN
    v_req_maktab_id := NULLIF(TRIM(NEW.raw_user_meta_data->>'requested_maktab_id'), '')::UUID;
  EXCEPTION WHEN invalid_text_representation THEN
    v_req_maktab_id := NULL;
  END;

  -- If requesting a brand-new Maktab, create a pending maktabs record
  IF v_req_maktab_name IS NOT NULL AND v_req_maktab_id IS NULL THEN
    v_slug := regexp_replace(lower(v_req_maktab_name), '[^a-z0-9]+', '-', 'g');
    v_slug := trim(both '-' from v_slug) || '-' || substr(gen_random_uuid()::TEXT, 1, 6);

    INSERT INTO public.maktabs (name, slug, status, created_by)
    VALUES (v_req_maktab_name, v_slug, 'pending', NEW.id)
    RETURNING id INTO v_new_maktab_id;

    v_req_maktab_id := v_new_maktab_id;
  END IF;

  -- ALWAYS force role = 'maktab_admin' and status = 'pending'.
  -- NEVER trust client-supplied role, status, or is_active from user_metadata.
  INSERT INTO public.profiles (
    id, full_name, email, role, status, is_active,
    maktab_id, requested_maktab_name, requested_maktab_id
  )
  VALUES (
    NEW.id,
    v_full_name,
    NEW.email,
    'maktab_admin',
    'pending',
    FALSE,
    NULL,
    v_req_maktab_name,
    v_req_maktab_id
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 5. PRIVILEGE-ESCALATION PROTECTION TRIGGERS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (
    NEW.role IS DISTINCT FROM OLD.role
    OR NEW.status IS DISTINCT FROM OLD.status
    OR NEW.is_active IS DISTINCT FROM OLD.is_active
    OR NEW.maktab_id IS DISTINCT FROM OLD.maktab_id
  ) AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Unauthorized: only a super_admin may change role, status, active state, or maktab assignment.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_maktab_status_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Unauthorized: only a super_admin may change a Maktab status.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_maktabs_prevent_escalation ON public.maktabs;
CREATE TRIGGER trg_maktabs_prevent_escalation
  BEFORE UPDATE ON public.maktabs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_maktab_status_escalation();

-- -----------------------------------------------------------------------------
-- 6. ADD maktab_id TO EVERY OPERATIONAL TABLE & BACKFILL TO LONE MASJID
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_default_maktab UUID;
BEGIN
  SELECT id INTO v_default_maktab FROM public.maktabs WHERE slug = 'lone-masjid' LIMIT 1;

  -- application_settings
  ALTER TABLE public.application_settings ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.application_settings SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.application_settings ALTER COLUMN maktab_id SET NOT NULL;

  -- academic_sessions
  ALTER TABLE public.academic_sessions ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.academic_sessions SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.academic_sessions ALTER COLUMN maktab_id SET NOT NULL;

  -- classes
  ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.classes SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.classes ALTER COLUMN maktab_id SET NOT NULL;

  -- students
  ALTER TABLE public.students ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.students SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.students ALTER COLUMN maktab_id SET NOT NULL;

  -- student_photos
  ALTER TABLE public.student_photos ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.student_photos SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.student_photos ALTER COLUMN maktab_id SET NOT NULL;

  -- attendance_periods
  ALTER TABLE public.attendance_periods ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.attendance_periods SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.attendance_periods ALTER COLUMN maktab_id SET NOT NULL;

  -- holidays
  ALTER TABLE public.holidays ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.holidays SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.holidays ALTER COLUMN maktab_id SET NOT NULL;

  -- attendance_records
  ALTER TABLE public.attendance_records ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.attendance_records SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.attendance_records ALTER COLUMN maktab_id SET NOT NULL;

  -- examination_groups
  ALTER TABLE public.examination_groups ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.examination_groups SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.examination_groups ALTER COLUMN maktab_id SET NOT NULL;

  -- subjects
  ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.subjects SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.subjects ALTER COLUMN maktab_id SET NOT NULL;

  -- student_marks
  ALTER TABLE public.student_marks ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.student_marks SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.student_marks ALTER COLUMN maktab_id SET NOT NULL;

  -- examination_results
  ALTER TABLE public.examination_results ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.examination_results SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.examination_results ALTER COLUMN maktab_id SET NOT NULL;

  -- fee_accounts
  ALTER TABLE public.fee_accounts ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.fee_accounts SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.fee_accounts ALTER COLUMN maktab_id SET NOT NULL;

  -- fee_payments
  ALTER TABLE public.fee_payments ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.fee_payments SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.fee_payments ALTER COLUMN maktab_id SET NOT NULL;

  -- fee_waivers
  ALTER TABLE public.fee_waivers ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE RESTRICT;
  UPDATE public.fee_waivers SET maktab_id = v_default_maktab WHERE maktab_id IS NULL;
  ALTER TABLE public.fee_waivers ALTER COLUMN maktab_id SET NOT NULL;

  -- audit_logs (nullable for global super_admin actions)
  ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS maktab_id UUID REFERENCES public.maktabs(id) ON DELETE SET NULL;
END $$;

-- Scope unique constraints per maktab_id so separate Maktabs can share names/codes/roll numbers
CREATE UNIQUE INDEX IF NOT EXISTS uq_settings_per_maktab ON public.application_settings (maktab_id);
ALTER TABLE public.classes DROP CONSTRAINT IF EXISTS uq_class_code;
CREATE UNIQUE INDEX IF NOT EXISTS uq_class_code_per_maktab ON public.classes (maktab_id, code);
ALTER TABLE public.academic_sessions DROP CONSTRAINT IF EXISTS academic_sessions_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_session_name_per_maktab ON public.academic_sessions (maktab_id, name);
DROP INDEX IF EXISTS idx_single_current_session;
CREATE UNIQUE INDEX IF NOT EXISTS idx_single_current_session_per_maktab
  ON public.academic_sessions (maktab_id, is_current) WHERE is_current = TRUE;
ALTER TABLE public.students DROP CONSTRAINT IF EXISTS students_student_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_code_per_maktab ON public.students (maktab_id, student_code);
ALTER TABLE public.fee_payments DROP CONSTRAINT IF EXISTS fee_payments_receipt_number_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_receipt_number_per_maktab ON public.fee_payments (maktab_id, receipt_number);

-- Tenant-scoped lookup indexes
CREATE INDEX IF NOT EXISTS idx_students_maktab ON public.students (maktab_id, session_id, class_id);
CREATE INDEX IF NOT EXISTS idx_classes_maktab ON public.classes (maktab_id);
CREATE INDEX IF NOT EXISTS idx_fee_payments_maktab ON public.fee_payments (maktab_id, payment_date);
CREATE INDEX IF NOT EXISTS idx_audit_logs_maktab ON public.audit_logs (maktab_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 7. STRICT MULTI-TENANT RLS POLICIES ON EVERY TABLE
-- -----------------------------------------------------------------------------
ALTER TABLE public.maktabs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.maktabs FROM anon;

-- Maktabs policies
DROP POLICY IF EXISTS "maktabs_select" ON public.maktabs;
CREATE POLICY "maktabs_select" ON public.maktabs FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR id = public.current_user_maktab_id()
    OR created_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "maktabs_insert_super_admin" ON public.maktabs;
CREATE POLICY "maktabs_insert_super_admin" ON public.maktabs FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "maktabs_update_super_admin" ON public.maktabs;
CREATE POLICY "maktabs_update_super_admin" ON public.maktabs FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- Profiles policies
DROP POLICY IF EXISTS "profiles_select_self_or_admin" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_multi" ON public.profiles;
CREATE POLICY "profiles_select_multi" ON public.profiles FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR public.is_super_admin());

DROP POLICY IF EXISTS "profiles_update_admin" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_super_admin" ON public.profiles;
CREATE POLICY "profiles_update_super_admin" ON public.profiles FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- Drop single-tenant policies and replace with strict maktab_id-isolated policies
DO $$
DECLARE
  t TEXT;
  pol RECORD;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'application_settings', 'academic_sessions', 'classes', 'students',
    'student_photos', 'attendance_periods', 'holidays', 'attendance_records',
    'examination_groups', 'subjects', 'student_marks', 'examination_results',
    'fee_accounts', 'fee_payments', 'fee_waivers', 'audit_logs'
  ]) LOOP
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, t);
    END LOOP;
  END LOOP;
END $$;

-- Settings, sessions, classes, periods, holidays, exam_groups, subjects
DO $$
DECLARE
  t TEXT;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'application_settings', 'academic_sessions', 'classes', 'students',
    'student_photos', 'attendance_periods', 'holidays', 'examination_groups',
    'subjects', 'examination_results', 'fee_accounts', 'fee_waivers'
  ]) LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.can_access_maktab(maktab_id))', t || '_select_maktab', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_maktab_admin_for(maktab_id))', t || '_insert_maktab', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_maktab_admin_for(maktab_id)) WITH CHECK (public.is_maktab_admin_for(maktab_id))', t || '_update_maktab', t);
  END LOOP;
END $$;

-- Attendance records & student marks (active staff/admin in own maktab)
CREATE POLICY "attendance_records_select_maktab" ON public.attendance_records FOR SELECT TO authenticated USING (public.can_access_maktab(maktab_id));
CREATE POLICY "attendance_records_insert_maktab" ON public.attendance_records FOR INSERT TO authenticated WITH CHECK (public.can_access_maktab(maktab_id));
CREATE POLICY "attendance_records_update_maktab" ON public.attendance_records FOR UPDATE TO authenticated USING (public.can_access_maktab(maktab_id)) WITH CHECK (public.can_access_maktab(maktab_id));

CREATE POLICY "student_marks_select_maktab" ON public.student_marks FOR SELECT TO authenticated USING (public.can_access_maktab(maktab_id));
CREATE POLICY "student_marks_insert_maktab" ON public.student_marks FOR INSERT TO authenticated WITH CHECK (public.can_access_maktab(maktab_id));
CREATE POLICY "student_marks_update_maktab" ON public.student_marks FOR UPDATE TO authenticated USING (public.can_access_maktab(maktab_id)) WITH CHECK (public.can_access_maktab(maktab_id));

-- Append-only fee payments (NO UPDATE/DELETE policy)
CREATE POLICY "fee_payments_select_maktab" ON public.fee_payments FOR SELECT TO authenticated USING (public.can_access_maktab(maktab_id));
CREATE POLICY "fee_payments_insert_maktab" ON public.fee_payments FOR INSERT TO authenticated WITH CHECK (public.is_maktab_admin_for(maktab_id));

-- Append-only audit logs
CREATE POLICY "audit_logs_select_maktab" ON public.audit_logs FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (maktab_id IS NOT NULL AND public.is_maktab_admin_for(maktab_id)));
CREATE POLICY "audit_logs_insert_maktab" ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin() OR (maktab_id IS NOT NULL AND public.can_access_maktab(maktab_id)));

-- Private student-photos Storage isolation by folder: {maktab_id}/{student_id}/...
DROP POLICY IF EXISTS "student_photos_storage_select" ON storage.objects;
DROP POLICY IF EXISTS "student_photos_storage_insert" ON storage.objects;
DROP POLICY IF EXISTS "student_photos_storage_update" ON storage.objects;
DROP POLICY IF EXISTS "student_photos_storage_delete" ON storage.objects;

CREATE POLICY "student_photos_storage_select_maktab"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'student-photos'
    AND (
      public.is_super_admin()
      OR (storage.foldername(name))[1] = public.current_user_maktab_id()::TEXT
    )
  );

CREATE POLICY "student_photos_storage_insert_maktab"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'student-photos'
    AND (
      public.is_super_admin()
      OR (storage.foldername(name))[1] = public.current_user_maktab_id()::TEXT
    )
  );

CREATE POLICY "student_photos_storage_update_maktab"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'student-photos'
    AND (
      public.is_super_admin()
      OR (storage.foldername(name))[1] = public.current_user_maktab_id()::TEXT
    )
  )
  WITH CHECK (
    bucket_id = 'student-photos'
    AND (
      public.is_super_admin()
      OR (storage.foldername(name))[1] = public.current_user_maktab_id()::TEXT
    )
  );

CREATE POLICY "student_photos_storage_delete_maktab"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'student-photos'
    AND (
      public.is_super_admin()
      OR (storage.foldername(name))[1] = public.current_user_maktab_id()::TEXT
    )
  );

-- -----------------------------------------------------------------------------
-- 8. MULTI-MAKTAB OVERVIEW VIEW (Super Admin Panel)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_maktab_overview_stats
WITH (security_invoker = true)
AS
SELECT
  m.id AS maktab_id,
  m.name,
  m.slug,
  m.area,
  m.status,
  COALESCE(st.student_count, 0) AS student_count,
  COALESCE(cl.class_count, 0) AS class_count,
  COALESCE(fp.total_collected, 0)::NUMERIC(12,2) AS total_collected,
  COALESCE(pu.pending_users, 0) AS pending_users
FROM public.maktabs m
LEFT JOIN (
  SELECT maktab_id, COUNT(*) AS student_count
  FROM public.students WHERE status <> 'archived' GROUP BY maktab_id
) st ON st.maktab_id = m.id
LEFT JOIN (
  SELECT maktab_id, COUNT(*) AS class_count
  FROM public.classes WHERE is_archived = FALSE GROUP BY maktab_id
) cl ON cl.maktab_id = m.id
LEFT JOIN (
  SELECT maktab_id, SUM(amount) AS total_collected
  FROM public.fee_payments GROUP BY maktab_id
) fp ON fp.maktab_id = m.id
LEFT JOIN (
  SELECT requested_maktab_id AS maktab_id, COUNT(*) AS pending_users
  FROM public.profiles WHERE status = 'pending' GROUP BY requested_maktab_id
) pu ON pu.maktab_id = m.id;

GRANT SELECT ON public.v_maktab_overview_stats TO authenticated;
