-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 012: Student Class Transfer History & Safe Permanent Delete RPC
-- Additive & idempotent. Safe to run after 001 -> ... -> 011.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. STUDENT CLASS TRANSFER HISTORY TABLE
-- Records every promotion or mid-term transfer while keeping past class & marks intact.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_class_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  maktab_id UUID NOT NULL REFERENCES public.maktabs(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  from_class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  from_class_name TEXT NOT NULL,
  to_class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  to_class_name TEXT NOT NULL,
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  session_name TEXT NOT NULL,
  to_session_id UUID REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  to_session_name TEXT,
  previous_roll_number TEXT NOT NULL DEFAULT '',
  new_roll_number TEXT,
  transfer_date DATE NOT NULL DEFAULT CURRENT_DATE,
  reason TEXT,
  marks_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT student_class_history_marks_summary_obj_check CHECK (jsonb_typeof(marks_summary) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_student_class_history_lookup
  ON public.student_class_history (maktab_id, student_id, transfer_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_class_history_student
  ON public.student_class_history (student_id);

-- Enforce strict Maktab isolation on all FK references
CREATE OR REPLACE FUNCTION public.enforce_same_maktab_class_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_maktab UUID;
  v_from_class_maktab UUID;
  v_to_class_maktab UUID;
  v_session_maktab UUID;
  v_to_session_maktab UUID;
BEGIN
  SELECT maktab_id INTO v_student_maktab FROM public.students WHERE id = NEW.student_id;
  SELECT maktab_id INTO v_from_class_maktab FROM public.classes WHERE id = NEW.from_class_id;
  SELECT maktab_id INTO v_to_class_maktab FROM public.classes WHERE id = NEW.to_class_id;
  SELECT maktab_id INTO v_session_maktab FROM public.academic_sessions WHERE id = NEW.session_id;

  IF v_student_maktab IS NULL OR v_student_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on student_class_history: student belongs to another Maktab.';
  END IF;
  IF v_from_class_maktab IS NULL OR v_from_class_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on student_class_history: source class belongs to another Maktab.';
  END IF;
  IF v_to_class_maktab IS NULL OR v_to_class_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on student_class_history: target class belongs to another Maktab.';
  END IF;
  IF v_session_maktab IS NULL OR v_session_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on student_class_history: source session belongs to another Maktab.';
  END IF;

  IF NEW.to_session_id IS NOT NULL THEN
    SELECT maktab_id INTO v_to_session_maktab FROM public.academic_sessions WHERE id = NEW.to_session_id;
    IF v_to_session_maktab IS NULL OR v_to_session_maktab <> NEW.maktab_id THEN
      RAISE EXCEPTION 'Cross-Maktab violation on student_class_history: target session belongs to another Maktab.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_student_class_history_same_maktab ON public.student_class_history;
CREATE TRIGGER trg_student_class_history_same_maktab
  BEFORE INSERT OR UPDATE ON public.student_class_history
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_maktab_class_history();

ALTER TABLE public.student_class_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.student_class_history FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.student_class_history TO authenticated;

DROP POLICY IF EXISTS "student_class_history_select_maktab" ON public.student_class_history;
CREATE POLICY "student_class_history_select_maktab"
  ON public.student_class_history FOR SELECT TO authenticated
  USING (public.can_access_maktab(maktab_id));

DROP POLICY IF EXISTS "student_class_history_insert_maktab" ON public.student_class_history;
CREATE POLICY "student_class_history_insert_maktab"
  ON public.student_class_history FOR INSERT TO authenticated
  WITH CHECK (public.is_maktab_admin_for(maktab_id));

DROP POLICY IF EXISTS "student_class_history_delete_maktab" ON public.student_class_history;
CREATE POLICY "student_class_history_delete_maktab"
  ON public.student_class_history FOR DELETE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id));

-- -----------------------------------------------------------------------------
-- 2. OPTIONAL HISTORICAL SNAPSHOT COLUMNS ON public.exam_results
-- Preserves the class name and session name even if renamed later.
-- -----------------------------------------------------------------------------
ALTER TABLE public.exam_results
  ADD COLUMN IF NOT EXISTS class_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS session_name_snapshot TEXT;

-- -----------------------------------------------------------------------------
-- 3. RESTORE Maktab-Scoped DELETE POLICY ON public.students
-- Migration 004 dropped 002 policies on students and recreated only SELECT/INSERT/UPDATE.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "students_delete_maktab" ON public.students;
CREATE POLICY "students_delete_maktab"
  ON public.students FOR DELETE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id));

-- -----------------------------------------------------------------------------
-- 4. CONTROLLED FORCE-DELETE RPC FOR TEST / MISTAKEN STUDENTS
-- Preserves append-only immutability on fee_payments & audit_logs for direct SQL/API,
-- while allowing an authorized admin who confirms permanent deletion to purge all
-- linked records of a single student cleanly inside one atomic transaction + audit log.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_TABLE_NAME = 'fee_payments'
     AND TG_OP = 'DELETE'
     AND current_setting('app.allow_student_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Table "%" is append-only. % operations are prohibited; record a reversal or adjustment entry instead.',
    TG_TABLE_NAME, TG_OP;
END;
$$;

CREATE OR REPLACE FUNCTION public.permanently_delete_student_cascade(
  p_student_id UUID,
  p_confirm_force BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID;
  v_maktab_id UUID;
  v_full_name TEXT;
  v_student_code TEXT;
  v_exam_count INTEGER := 0;
  v_mark_count INTEGER := 0;
  v_att_count INTEGER := 0;
  v_pay_count INTEGER := 0;
  v_waiver_count INTEGER := 0;
  v_history_count INTEGER := 0;
  v_total_linked INTEGER := 0;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: valid authenticated session required.';
  END IF;

  SELECT maktab_id, full_name, student_code
  INTO v_maktab_id, v_full_name, v_student_code
  FROM public.students
  WHERE id = p_student_id;

  IF NOT FOUND OR v_maktab_id IS NULL THEN
    RAISE EXCEPTION 'Student record not found.';
  END IF;

  IF NOT public.is_maktab_admin_for(v_maktab_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required for Maktab %.', v_maktab_id;
  END IF;

  SELECT COUNT(*) INTO v_exam_count FROM public.exam_results WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  SELECT COUNT(*) INTO v_mark_count FROM public.student_marks WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  SELECT COUNT(*) INTO v_att_count FROM public.attendance_records WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  SELECT COUNT(*) INTO v_pay_count FROM public.fee_payments WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  SELECT COUNT(*) INTO v_waiver_count FROM public.fee_waivers WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  SELECT COUNT(*) INTO v_history_count FROM public.student_class_history WHERE student_id = p_student_id AND maktab_id = v_maktab_id;

  v_total_linked := v_exam_count + v_mark_count + v_att_count + v_pay_count + v_waiver_count + v_history_count;

  IF v_total_linked > 0 AND NOT COALESCE(p_confirm_force, FALSE) THEN
    RAISE EXCEPTION 'Student has % linked record(s). Confirm permanent deletion or archive instead.', v_total_linked;
  END IF;

  DELETE FROM public.exam_results WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  DELETE FROM public.student_marks WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  DELETE FROM public.examination_results WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  DELETE FROM public.attendance_records WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  DELETE FROM public.fee_waivers WHERE student_id = p_student_id AND maktab_id = v_maktab_id;

  PERFORM set_config('app.allow_student_purge', 'on', true);
  DELETE FROM public.fee_payments
  WHERE student_id = p_student_id AND maktab_id = v_maktab_id AND corrects_payment_id IS NOT NULL;
  DELETE FROM public.fee_payments
  WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  PERFORM set_config('app.allow_student_purge', 'off', true);

  DELETE FROM public.fee_accounts WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  DELETE FROM public.student_class_history WHERE student_id = p_student_id AND maktab_id = v_maktab_id;
  DELETE FROM public.student_photos WHERE student_id = p_student_id;

  DELETE FROM public.students WHERE id = p_student_id AND maktab_id = v_maktab_id;

  INSERT INTO public.audit_logs (actor_id, maktab_id, action, entity_type, entity_id, details)
  VALUES (
    v_caller_id,
    v_maktab_id,
    'STUDENT_DELETED',
    'student',
    p_student_id::TEXT,
    jsonb_build_object(
      'studentName', v_full_name,
      'studentCode', v_student_code,
      'forcedCascade', (v_total_linked > 0),
      'purgedCounts', jsonb_build_object(
        'examResults', v_exam_count,
        'studentMarks', v_mark_count,
        'attendanceRecords', v_att_count,
        'feePayments', v_pay_count,
        'feeWaivers', v_waiver_count,
        'classHistory', v_history_count
      )
    )
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'deletedStudentId', p_student_id,
    'studentCode', v_student_code,
    'purgedTotal', v_total_linked
  );
END;
$$;

REVOKE ALL ON FUNCTION public.permanently_delete_student_cascade(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.permanently_delete_student_cascade(UUID, BOOLEAN) TO authenticated;
