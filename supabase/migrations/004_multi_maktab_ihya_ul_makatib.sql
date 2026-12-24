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

-- -----------------------------------------------------------------------------
-- 9. CROSS-MAKTAB FOREIGN KEY INTEGRITY TRIGGERS
-- Prevents a student in Maktab A from ever being attached to a class,
-- attendance record, mark, fee account, payment, or waiver in Maktab B.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_same_maktab_student_class()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class_maktab UUID;
BEGIN
  SELECT maktab_id INTO v_class_maktab FROM public.classes WHERE id = NEW.class_id;
  IF v_class_maktab IS NULL OR v_class_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab integrity violation: student and class must belong to the same Maktab.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_students_same_maktab_class ON public.students;
CREATE TRIGGER trg_students_same_maktab_class
  BEFORE INSERT OR UPDATE OF class_id, maktab_id ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_maktab_student_class();

CREATE OR REPLACE FUNCTION public.enforce_same_maktab_child()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_maktab UUID;
BEGIN
  SELECT maktab_id INTO v_student_maktab FROM public.students WHERE id = NEW.student_id;
  IF v_student_maktab IS NULL OR v_student_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab integrity violation on "%": student belongs to a different Maktab.', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_same_maktab ON public.attendance_records;
CREATE TRIGGER trg_attendance_same_maktab
  BEFORE INSERT OR UPDATE OF student_id, maktab_id ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_maktab_child();

DROP TRIGGER IF EXISTS trg_marks_same_maktab ON public.student_marks;
CREATE TRIGGER trg_marks_same_maktab
  BEFORE INSERT OR UPDATE OF student_id, maktab_id ON public.student_marks
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_maktab_child();

DROP TRIGGER IF EXISTS trg_fee_accounts_same_maktab ON public.fee_accounts;
CREATE TRIGGER trg_fee_accounts_same_maktab
  BEFORE INSERT OR UPDATE OF student_id, maktab_id ON public.fee_accounts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_maktab_child();

DROP TRIGGER IF EXISTS trg_fee_payments_same_maktab ON public.fee_payments;
CREATE TRIGGER trg_fee_payments_same_maktab
  BEFORE INSERT ON public.fee_payments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_maktab_child();

DROP TRIGGER IF EXISTS trg_fee_waivers_same_maktab ON public.fee_waivers;
CREATE TRIGGER trg_fee_waivers_same_maktab
  BEFORE INSERT OR UPDATE OF student_id, maktab_id ON public.fee_waivers
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_maktab_child();

-- -----------------------------------------------------------------------------
-- 10. MULTI-MAKTAB FEE BALANCE & MERIT RANKING VIEWS (security_invoker = true)
-- Ranks strictly partitioned by (maktab_id, session_id, class_id, is_ranking_eligible).
-- Drop dependent views first so adding leading column `maktab_id` succeeds cleanly.
-- -----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.v_class_merit_rankings;
DROP VIEW IF EXISTS public.v_student_fee_balances;

CREATE OR REPLACE VIEW public.v_student_fee_balances
WITH (security_invoker = true)
AS
SELECT
  s.maktab_id,
  s.session_id,
  s.class_id,
  s.id AS student_id,
  COALESCE(fa.id, NULL) AS fee_account_id,
  COALESCE(fa.total_applicable_fee, c.default_fee, sess.default_annual_fee, 0)::NUMERIC(12,2) AS total_applicable_fee,
  COALESCE(pay.total_paid, 0)::NUMERIC(12,2) AS total_paid,
  COALESCE(w.total_waived, 0)::NUMERIC(12,2) AS total_waived,
  GREATEST(
    0,
    COALESCE(fa.total_applicable_fee, c.default_fee, sess.default_annual_fee, 0)
      - COALESCE(pay.total_paid, 0)
      - COALESCE(w.total_waived, 0)
  )::NUMERIC(12,2) AS outstanding_fee,
  CASE
    WHEN GREATEST(
      0,
      COALESCE(fa.total_applicable_fee, c.default_fee, sess.default_annual_fee, 0)
        - COALESCE(pay.total_paid, 0)
        - COALESCE(w.total_waived, 0)
    ) <= 0
      AND COALESCE(w.total_waived, 0) > 0
      AND COALESCE(pay.total_paid, 0) < COALESCE(fa.total_applicable_fee, c.default_fee, sess.default_annual_fee, 0)
      THEN 'WAIVED'
    WHEN GREATEST(
      0,
      COALESCE(fa.total_applicable_fee, c.default_fee, sess.default_annual_fee, 0)
        - COALESCE(pay.total_paid, 0)
        - COALESCE(w.total_waived, 0)
    ) <= 0
      THEN 'CLEARED'
    WHEN COALESCE(pay.total_paid, 0) > 0 OR COALESCE(w.total_waived, 0) > 0
      THEN 'PARTIALLY_PAID'
    ELSE 'DUE'
  END AS fee_status
FROM public.students s
JOIN public.classes c ON c.id = s.class_id AND c.maktab_id = s.maktab_id
JOIN public.academic_sessions sess ON sess.id = s.session_id AND sess.maktab_id = s.maktab_id
LEFT JOIN public.fee_accounts fa
  ON fa.maktab_id = s.maktab_id AND fa.session_id = s.session_id AND fa.student_id = s.id
LEFT JOIN (
  SELECT fee_account_id, SUM(amount) AS total_paid
  FROM public.fee_payments
  GROUP BY fee_account_id
) pay ON pay.fee_account_id = fa.id
LEFT JOIN (
  SELECT fee_account_id, SUM(amount) AS total_waived
  FROM public.fee_waivers
  WHERE status = 'approved'
  GROUP BY fee_account_id
) w ON w.fee_account_id = fa.id;

CREATE OR REPLACE VIEW public.v_class_merit_rankings
WITH (security_invoker = true)
AS
WITH period_totals AS (
  SELECT
    maktab_id,
    session_id,
    COUNT(*) AS total_periods,
    SUM(COALESCE(manual_working_days, calculated_working_days))::NUMERIC(8,2) AS total_working_days
  FROM public.attendance_periods
  GROUP BY maktab_id, session_id
),
student_att AS (
  SELECT
    ar.maktab_id,
    ar.session_id,
    ar.student_id,
    COUNT(*) FILTER (WHERE ar.present_days IS NOT NULL) AS entered_periods,
    COALESCE(SUM(ar.present_days), 0)::NUMERIC(8,2) AS total_present_days
  FROM public.attendance_records ar
  GROUP BY ar.maktab_id, ar.session_id, ar.student_id
),
subject_totals AS (
  SELECT
    s.maktab_id,
    s.id AS session_id,
    c.id AS class_id,
    COUNT(sub.id) AS total_subjects,
    COALESCE(SUM(sub.max_marks), 0)::NUMERIC(8,2) AS exam_max_marks
  FROM public.classes c
  JOIN public.academic_sessions s ON s.maktab_id = c.maktab_id
  LEFT JOIN public.subjects sub
    ON sub.maktab_id = s.maktab_id
   AND sub.session_id = s.id
   AND sub.is_active = TRUE
   AND (sub.class_id IS NULL OR sub.class_id = c.id)
  GROUP BY s.maktab_id, s.id, c.id
),
student_exam AS (
  SELECT
    sm.maktab_id,
    sm.session_id,
    sm.student_id,
    COUNT(*) FILTER (WHERE sm.is_absent = TRUE OR sm.obtained_marks IS NOT NULL) AS entered_subjects,
    COALESCE(SUM(CASE WHEN sm.is_absent THEN 0 ELSE COALESCE(sm.obtained_marks, 0) END), 0)::NUMERIC(8,2) AS exam_obtained
  FROM public.student_marks sm
  JOIN public.subjects sub ON sub.id = sm.subject_id AND sub.is_active = TRUE
  GROUP BY sm.maktab_id, sm.session_id, sm.student_id
),
base AS (
  SELECT
    s.maktab_id,
    s.session_id,
    s.class_id,
    s.id AS student_id,
    s.roll_number,
    s.full_name,
    COALESCE(pt.total_working_days, 0) AS total_working_days,
    COALESCE(sa.total_present_days, 0) AS total_present_days,
    CASE
      WHEN COALESCE(pt.total_working_days, 0) > 0
        THEN ROUND((COALESCE(sa.total_present_days, 0) / pt.total_working_days) * sess.attendance_max_marks, 2)
      ELSE 0
    END::NUMERIC(8,2) AS attendance_marks,
    sess.attendance_max_marks,
    COALESCE(se.exam_obtained, 0) AS exam_obtained,
    CASE
      WHEN COALESCE(st.exam_max_marks, 0) > 0 THEN st.exam_max_marks
      ELSE sess.exam_max_marks
    END AS exam_max_marks,
    ROUND(
      COALESCE(se.exam_obtained, 0) +
      CASE
        WHEN COALESCE(pt.total_working_days, 0) > 0
          THEN (COALESCE(sa.total_present_days, 0) / pt.total_working_days) * sess.attendance_max_marks
        ELSE 0
      END,
      2
    )::NUMERIC(8,2) AS grand_total,
    ROUND(
      (CASE WHEN COALESCE(st.exam_max_marks, 0) > 0 THEN st.exam_max_marks ELSE sess.exam_max_marks END)
      + sess.attendance_max_marks,
      2
    )::NUMERIC(8,2) AS grand_max_marks,
    fb.fee_status,
    fb.outstanding_fee,
    (
      COALESCE(st.total_subjects, 0) > 0
      AND COALESCE(se.entered_subjects, 0) >= COALESCE(st.total_subjects, 0)
      AND (COALESCE(pt.total_periods, 0) = 0 OR COALESCE(sa.entered_periods, 0) >= COALESCE(pt.total_periods, 0))
    ) AS is_complete,
    (
      fb.fee_status IN ('CLEARED', 'WAIVED')
      AND COALESCE(st.total_subjects, 0) > 0
      AND COALESCE(se.entered_subjects, 0) >= COALESCE(st.total_subjects, 0)
      AND (COALESCE(pt.total_periods, 0) = 0 OR COALESCE(sa.entered_periods, 0) >= COALESCE(pt.total_periods, 0))
    ) AS is_ranking_eligible,
    COALESCE(aset.ranking_tie_strategy, 'competition') AS tie_strategy,
    COALESCE(aset.ranking_basis, 'grand_total') AS ranking_basis
  FROM public.students s
  JOIN public.academic_sessions sess ON sess.id = s.session_id AND sess.maktab_id = s.maktab_id
  JOIN public.v_student_fee_balances fb
    ON fb.maktab_id = s.maktab_id AND fb.session_id = s.session_id AND fb.student_id = s.id
  LEFT JOIN public.application_settings aset ON aset.maktab_id = s.maktab_id
  LEFT JOIN period_totals pt ON pt.maktab_id = s.maktab_id AND pt.session_id = s.session_id
  LEFT JOIN student_att sa ON sa.maktab_id = s.maktab_id AND sa.session_id = s.session_id AND sa.student_id = s.id
  LEFT JOIN subject_totals st ON st.maktab_id = s.maktab_id AND st.session_id = s.session_id AND st.class_id = s.class_id
  LEFT JOIN student_exam se ON se.maktab_id = s.maktab_id AND se.session_id = s.session_id AND se.student_id = s.id
  WHERE s.status NOT IN ('archived', 'transferred')
)
SELECT
  b.maktab_id,
  b.session_id,
  b.class_id,
  b.student_id,
  b.roll_number,
  b.full_name,
  b.total_working_days,
  b.total_present_days,
  b.attendance_marks,
  b.attendance_max_marks,
  b.exam_obtained,
  b.exam_max_marks,
  b.grand_total,
  b.grand_max_marks,
  CASE
    WHEN b.grand_max_marks > 0 THEN ROUND((b.grand_total / b.grand_max_marks) * 100, 2)
    ELSE 0
  END::NUMERIC(6,2) AS percentage,
  b.fee_status,
  b.outstanding_fee,
  b.is_complete,
  b.is_ranking_eligible,
  CASE
    WHEN NOT b.fee_status IN ('CLEARED', 'WAIVED') AND NOT b.is_complete
      THEN 'Outstanding fee & incomplete marks/attendance'
    WHEN NOT b.fee_status IN ('CLEARED', 'WAIVED')
      THEN 'Not eligible for official class ranking due to outstanding fees.'
    WHEN NOT b.is_complete
      THEN 'Incomplete examination marks or attendance entries.'
    ELSE NULL
  END AS ineligibility_reason,
  CASE
    WHEN b.is_ranking_eligible THEN
      CASE b.tie_strategy
        WHEN 'dense' THEN DENSE_RANK() OVER (
          PARTITION BY b.maktab_id, b.session_id, b.class_id, b.is_ranking_eligible
          ORDER BY (
            CASE b.ranking_basis
              WHEN 'exam_total' THEN b.exam_obtained
              WHEN 'percentage' THEN CASE WHEN b.grand_max_marks > 0 THEN (b.grand_total / b.grand_max_marks) * 100 ELSE 0 END
              ELSE b.grand_total
            END
          ) DESC
        )
        WHEN 'ordinal' THEN ROW_NUMBER() OVER (
          PARTITION BY b.maktab_id, b.session_id, b.class_id, b.is_ranking_eligible
          ORDER BY (
            CASE b.ranking_basis
              WHEN 'exam_total' THEN b.exam_obtained
              WHEN 'percentage' THEN CASE WHEN b.grand_max_marks > 0 THEN (b.grand_total / b.grand_max_marks) * 100 ELSE 0 END
              ELSE b.grand_total
            END
          ) DESC, b.roll_number ASC
        )
        ELSE RANK() OVER (
          PARTITION BY b.maktab_id, b.session_id, b.class_id, b.is_ranking_eligible
          ORDER BY (
            CASE b.ranking_basis
              WHEN 'exam_total' THEN b.exam_obtained
              WHEN 'percentage' THEN CASE WHEN b.grand_max_marks > 0 THEN (b.grand_total / b.grand_max_marks) * 100 ELSE 0 END
              ELSE b.grand_total
            END
          ) DESC
        )
      END
    ELSE NULL
  END::INTEGER AS official_rank
FROM base b;

GRANT SELECT ON public.v_student_fee_balances TO authenticated;
GRANT SELECT ON public.v_class_merit_rankings TO authenticated;

-- -----------------------------------------------------------------------------
-- 11. ATOMIC SUPER ADMIN APPROVAL RPC
-- Approves a pending signup profile AND activates their requested Maktab
-- inside a single Postgres transaction, recording an audit log entry.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_signup_request(
  p_profile_id UUID,
  p_maktab_id UUID,
  p_role TEXT DEFAULT 'maktab_admin'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Unauthorized: only a super_admin may approve signup requests.';
  END IF;

  IF p_role NOT IN ('maktab_admin', 'staff') THEN
    RAISE EXCEPTION 'Invalid target role: %. Allowed: maktab_admin, staff.', p_role;
  END IF;

  -- Activate Maktab if it was pending
  UPDATE public.maktabs
  SET
    status = 'active',
    approved_by = (SELECT auth.uid()),
    approved_at = NOW(),
    updated_at = NOW()
  WHERE id = p_maktab_id
    AND status = 'pending';

  -- Activate profile and bind to the approved Maktab
  UPDATE public.profiles
  SET
    maktab_id = p_maktab_id,
    role = p_role,
    status = 'active',
    is_active = TRUE,
    updated_at = NOW()
  WHERE id = p_profile_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile % not found.', p_profile_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, maktab_id, action, entity_type, entity_id, details)
  VALUES (
    (SELECT auth.uid()),
    p_maktab_id,
    'APPROVE_SIGNUP_REQUEST',
    'profile',
    p_profile_id::TEXT,
    jsonb_build_object('role', p_role, 'maktab_id', p_maktab_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_signup_request(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_signup_request(UUID, UUID, TEXT) TO authenticated;
