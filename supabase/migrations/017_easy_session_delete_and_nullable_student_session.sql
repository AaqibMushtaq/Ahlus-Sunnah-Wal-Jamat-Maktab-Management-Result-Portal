-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 017: Safe Session Deletion (ON DELETE SET NULL), Nullable
--                students.session_id ("No Session"), Null-Safe Views, and
--                Atomic Session Delete / Reassign RPCs
-- Additive & idempotent. Safe to run after 001 -> ... -> 016.
-- Does NOT destroy financial (fee_payments/waivers/expenses) or academic marks.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. SAFE APPEND-ONLY GUARD UPDATE (ALLOW INTERNAL SESSION DETACH ONLY)
-- Allows updating fee_payments.session_id -> NULL strictly inside an atomic
-- session-delete transaction while keeping all financial columns & rows immutable.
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

  IF TG_TABLE_NAME = 'fee_payments'
     AND TG_OP = 'UPDATE'
     AND current_setting('app.allow_session_detach', true) = 'on'
     AND NEW.id = OLD.id
     AND NEW.maktab_id = OLD.maktab_id
     AND NEW.fee_account_id = OLD.fee_account_id
     AND NEW.student_id = OLD.student_id
     AND NEW.receipt_number = OLD.receipt_number
     AND NEW.amount = OLD.amount
     AND NEW.payment_date = OLD.payment_date
     AND NEW.payment_method = OLD.payment_method
     AND NEW.entry_type = OLD.entry_type
     AND NEW.session_id IS NULL THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Table "%" is append-only. % operations are prohibited; record a reversal or adjustment entry instead.',
    TG_TABLE_NAME, TG_OP;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. NULL-SAFE Maktab CONSISTENCY TRIGGERS WHEN session_id IS DETACHED (NULL)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_same_maktab_class_session()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class_maktab UUID;
  v_sess_maktab UUID;
BEGIN
  SELECT maktab_id INTO v_class_maktab FROM public.classes WHERE id = NEW.class_id;
  IF v_class_maktab IS NULL OR v_class_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on "%": class does not belong to maktab %.', TG_TABLE_NAME, NEW.maktab_id;
  END IF;

  IF NEW.session_id IS NOT NULL THEN
    SELECT maktab_id INTO v_sess_maktab FROM public.academic_sessions WHERE id = NEW.session_id;
    IF v_sess_maktab IS NULL OR v_sess_maktab <> NEW.maktab_id THEN
      RAISE EXCEPTION 'Cross-Maktab violation on "%": session does not belong to maktab %.', TG_TABLE_NAME, NEW.maktab_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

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

  IF v_student_maktab IS NULL OR v_student_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on student_class_history: student belongs to another Maktab.';
  END IF;
  IF v_from_class_maktab IS NULL OR v_from_class_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on student_class_history: source class belongs to another Maktab.';
  END IF;
  IF v_to_class_maktab IS NULL OR v_to_class_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on student_class_history: target class belongs to another Maktab.';
  END IF;

  IF NEW.session_id IS NOT NULL THEN
    SELECT maktab_id INTO v_session_maktab FROM public.academic_sessions WHERE id = NEW.session_id;
    IF v_session_maktab IS NULL OR v_session_maktab <> NEW.maktab_id THEN
      RAISE EXCEPTION 'Cross-Maktab violation on student_class_history: source session belongs to another Maktab.';
    END IF;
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

-- -----------------------------------------------------------------------------
-- 2B. SELF-CONTAINED IDEMPOTENT COLUMN & TABLE GUARDS (005 -> 015 PARITY)
-- Ensures all columns selected by v_student_fee_balances, v_class_merit_rankings,
-- v_student_exam_summary, and session detach RPCs exist cleanly with exact
-- original types/defaults/constraints even if earlier migrations (010-015) were
-- skipped before running 017. Never drops or overwrites existing rows.
-- -----------------------------------------------------------------------------

-- Ensure students status constraint + 005/006/011 columns exist
DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  FOR v_constraint_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'students'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.students DROP CONSTRAINT IF EXISTS %I', v_constraint_name);
  END LOOP;
END $$;

ALTER TABLE public.students
  ADD CONSTRAINT students_status_check
  CHECK (status IN ('active', 'inactive', 'archived', 'transferred', 'suspended'));

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS auto_deduct_fee BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS monthly_fee_amount NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS auto_deduct_day INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS fee_payment_mode TEXT NOT NULL DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS auto_start_month TEXT,
  ADD COLUMN IF NOT EXISTS fee_pending_from_date DATE,
  ADD COLUMN IF NOT EXISTS fee_pending_till_date DATE,
  ADD COLUMN IF NOT EXISTS legacy_arrears_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS suspension_reason TEXT;

ALTER TABLE public.students DROP CONSTRAINT IF EXISTS students_auto_deduct_day_check;
ALTER TABLE public.students
  ADD CONSTRAINT students_auto_deduct_day_check CHECK (auto_deduct_day BETWEEN 1 AND 28);

ALTER TABLE public.students DROP CONSTRAINT IF EXISTS students_fee_payment_mode_check;
ALTER TABLE public.students
  ADD CONSTRAINT students_fee_payment_mode_check CHECK (fee_payment_mode IN ('monthly', 'auto'));

ALTER TABLE public.students DROP CONSTRAINT IF EXISTS students_auto_start_month_check;
ALTER TABLE public.students
  ADD CONSTRAINT students_auto_start_month_check
  CHECK (auto_start_month IS NULL OR auto_start_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

ALTER TABLE public.students DROP CONSTRAINT IF EXISTS students_fee_pending_range_check;
ALTER TABLE public.students
  ADD CONSTRAINT students_fee_pending_range_check
  CHECK (
    fee_pending_till_date IS NULL
    OR fee_pending_from_date IS NULL
    OR fee_pending_till_date >= fee_pending_from_date
  );

ALTER TABLE public.students DROP CONSTRAINT IF EXISTS students_legacy_arrears_check;
ALTER TABLE public.students
  ADD CONSTRAINT students_legacy_arrears_check CHECK (legacy_arrears_amount >= 0);

-- Ensure 005/006 fee_payments columns exist
ALTER TABLE public.fee_payments
  ADD COLUMN IF NOT EXISTS fee_month TEXT,
  ADD COLUMN IF NOT EXISTS entry_source TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS covered_from_date DATE,
  ADD COLUMN IF NOT EXISTS covered_till_date DATE;

ALTER TABLE public.fee_payments DROP CONSTRAINT IF EXISTS fee_payments_entry_source_check;
ALTER TABLE public.fee_payments
  ADD CONSTRAINT fee_payments_entry_source_check
  CHECK (entry_source IN ('manual', 'auto_deduct', 'advance_topup', 'reversal'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_single_auto_deduct_per_student_month
  ON public.fee_payments (maktab_id, student_id, fee_month)
  WHERE entry_source = 'auto_deduct' AND fee_month IS NOT NULL;

-- Ensure 007 exams columns exist
ALTER TABLE public.exams
  ADD COLUMN IF NOT EXISTS exam_status TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS period_from_date DATE,
  ADD COLUMN IF NOT EXISTS period_till_date DATE;

ALTER TABLE public.exams DROP CONSTRAINT IF EXISTS exams_exam_status_check;
ALTER TABLE public.exams
  ADD CONSTRAINT exams_exam_status_check CHECK (exam_status IN ('draft', 'published', 'pending'));

ALTER TABLE public.exams DROP CONSTRAINT IF EXISTS exams_period_range_check;
ALTER TABLE public.exams
  ADD CONSTRAINT exams_period_range_check
  CHECK (period_till_date IS NULL OR period_from_date IS NULL OR period_till_date >= period_from_date);

-- Ensure 007 / 008 / 011 (subject_remarks) / 012 (session_name_snapshot) exam_results columns exist
ALTER TABLE public.exam_results
  ADD COLUMN IF NOT EXISTS exam_date DATE,
  ADD COLUMN IF NOT EXISTS exam_status TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS period_from_date DATE,
  ADD COLUMN IF NOT EXISTS period_till_date DATE,
  ADD COLUMN IF NOT EXISTS attendance_present_days INTEGER,
  ADD COLUMN IF NOT EXISTS attendance_working_days INTEGER,
  ADD COLUMN IF NOT EXISTS attendance_sundays_count INTEGER,
  ADD COLUMN IF NOT EXISTS attendance_months_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS custom_scores JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS field_schema_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS quran_max_total NUMERIC(6,2) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS deeniyaat_max_total NUMERIC(6,2) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS attendance_max_total NUMERIC(6,2) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS overall_max_total NUMERIC(6,2) NOT NULL DEFAULT 300,
  ADD COLUMN IF NOT EXISTS custom_quran_total NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS custom_deeniyaat_total NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS custom_grand_total NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS subject_remarks JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS class_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS session_name_snapshot TEXT;

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_exam_status_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_exam_status_check CHECK (exam_status IN ('draft', 'published', 'pending'));

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_period_range_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_period_range_check
  CHECK (period_till_date IS NULL OR period_from_date IS NULL OR period_till_date >= period_from_date);

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_att_present_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_att_present_check
  CHECK (attendance_present_days IS NULL OR attendance_present_days >= 0);

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_att_working_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_att_working_check
  CHECK (attendance_working_days IS NULL OR attendance_working_days >= 0);

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_att_sundays_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_att_sundays_check
  CHECK (attendance_sundays_count IS NULL OR attendance_sundays_count >= 0);

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_att_bounds_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_att_bounds_check
  CHECK (
    attendance_present_days IS NULL
    OR attendance_working_days IS NULL
    OR attendance_present_days <= attendance_working_days
  );

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_att_json_array_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_att_json_array_check
  CHECK (jsonb_typeof(attendance_months_breakdown) = 'array');

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_custom_scores_obj_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_custom_scores_obj_check
  CHECK (jsonb_typeof(custom_scores) = 'object');

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_field_snapshot_arr_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_field_snapshot_arr_check
  CHECK (jsonb_typeof(field_schema_snapshot) = 'array');

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_subject_remarks_obj_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_subject_remarks_obj_check
  CHECK (jsonb_typeof(subject_remarks) = 'object');

-- Ensure 012/015 student_class_history table + columns exist if 012/015 were not yet executed
CREATE TABLE IF NOT EXISTS public.student_class_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  maktab_id UUID NOT NULL REFERENCES public.maktabs(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  from_class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  from_class_name TEXT NOT NULL,
  to_class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  to_class_name TEXT NOT NULL,
  session_id UUID REFERENCES public.academic_sessions(id) ON DELETE SET NULL,
  session_name TEXT NOT NULL,
  to_session_id UUID REFERENCES public.academic_sessions(id) ON DELETE SET NULL,
  to_session_name TEXT,
  previous_roll_number TEXT NOT NULL DEFAULT '',
  new_roll_number TEXT,
  transfer_date DATE NOT NULL DEFAULT CURRENT_DATE,
  transfer_type TEXT NOT NULL DEFAULT 'promoted',
  reason TEXT,
  marks_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT student_class_history_marks_summary_obj_check CHECK (jsonb_typeof(marks_summary) = 'object')
);

ALTER TABLE public.student_class_history
  ADD COLUMN IF NOT EXISTS session_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS to_session_name TEXT,
  ADD COLUMN IF NOT EXISTS transfer_type TEXT NOT NULL DEFAULT 'promoted';

ALTER TABLE public.student_class_history DROP CONSTRAINT IF EXISTS student_class_history_transfer_type_check;
ALTER TABLE public.student_class_history
  ADD CONSTRAINT student_class_history_transfer_type_check
  CHECK (transfer_type IN ('promoted', 'demoted'));

CREATE INDEX IF NOT EXISTS idx_student_class_history_lookup
  ON public.student_class_history (maktab_id, student_id, transfer_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_class_history_student
  ON public.student_class_history (student_id);

DROP TRIGGER IF EXISTS trg_student_class_history_same_maktab ON public.student_class_history;
CREATE TRIGGER trg_student_class_history_same_maktab
  BEFORE INSERT OR UPDATE ON public.student_class_history
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_maktab_class_history();

ALTER TABLE public.student_class_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.student_class_history FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.student_class_history TO authenticated;

DROP POLICY IF EXISTS "student_class_history_select_maktab" ON public.student_class_history;
CREATE POLICY "student_class_history_select_maktab"
  ON public.student_class_history FOR SELECT TO authenticated
  USING (public.can_access_maktab(maktab_id));

DROP POLICY IF EXISTS "student_class_history_insert_maktab" ON public.student_class_history;
CREATE POLICY "student_class_history_insert_maktab"
  ON public.student_class_history FOR INSERT TO authenticated
  WITH CHECK (public.is_maktab_admin_for(maktab_id));

DROP POLICY IF EXISTS "student_class_history_update_maktab" ON public.student_class_history;
CREATE POLICY "student_class_history_update_maktab"
  ON public.student_class_history FOR UPDATE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id))
  WITH CHECK (public.is_maktab_admin_for(maktab_id));

DROP POLICY IF EXISTS "student_class_history_delete_maktab" ON public.student_class_history;
CREATE POLICY "student_class_history_delete_maktab"
  ON public.student_class_history FOR DELETE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id));

-- -----------------------------------------------------------------------------
-- 3. MAKE session_id NULLABLE & CONVERT academic_sessions FKs TO ON DELETE SET NULL
-- Never uses ON DELETE CASCADE on students, fee_payments, fee_waivers, marks, or expenses.
-- Preserves every student and all historical financial/academic records cleanly.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_rec RECORD;
  v_col TEXT;
BEGIN
  -- Drop NOT NULL on all nullable-safe tables referencing academic_sessions(id)
  FOR v_col IN SELECT unnest(ARRAY[
    'students',
    'attendance_periods',
    'holidays',
    'attendance_records',
    'examination_groups',
    'subjects',
    'student_marks',
    'examination_results',
    'fee_accounts',
    'fee_payments',
    'fee_waivers',
    'class_syllabi',
    'exams',
    'exam_results',
    'expenses',
    'student_class_history'
  ]) LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = v_col AND column_name = 'session_id' AND is_nullable = 'NO'
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN session_id DROP NOT NULL', v_col);
    END IF;
  END LOOP;

  -- Rewrite every foreign key constraint referencing public.academic_sessions(id) to ON DELETE SET NULL
  FOR v_rec IN
    SELECT
      con.conname AS constraint_name,
      rel.relname AS table_name,
      att.attname AS column_name
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    JOIN pg_class ref ON ref.oid = con.confrelid
    JOIN pg_namespace ref_nsp ON ref_nsp.oid = ref.relnamespace
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
    WHERE nsp.nspname = 'public'
      AND ref_nsp.nspname = 'public'
      AND ref.relname = 'academic_sessions'
      AND con.contype = 'f'
      AND array_length(con.conkey, 1) = 1
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', v_rec.table_name, v_rec.constraint_name);
    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.academic_sessions(id) ON DELETE SET NULL',
      v_rec.table_name,
      v_rec.constraint_name,
      v_rec.column_name
    );
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 4. REBUILD VIEWS WITH LEFT JOIN academic_sessions SO session_id IS NULL NEVER DROPS ROWS
-- Strictly preserves security_invoker = true & revokes anon access.
-- -----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.v_student_exam_summary;
DROP VIEW IF EXISTS public.v_class_merit_rankings;
DROP VIEW IF EXISTS public.v_student_fee_balances;

CREATE VIEW public.v_student_fee_balances
WITH (security_invoker = true)
AS
SELECT
  s.maktab_id,
  s.session_id,
  s.class_id,
  s.id AS student_id,
  COALESCE(fa.id, NULL) AS fee_account_id,
  s.fee_payment_mode,
  COALESCE(s.monthly_fee_amount, c.default_fee, sess.default_annual_fee, 0)::NUMERIC(10,2) AS monthly_fee_amount,
  s.auto_start_month,
  s.auto_deduct_day,
  s.fee_pending_from_date,
  s.fee_pending_till_date,
  s.legacy_arrears_amount,
  COALESCE(fa.total_applicable_fee, c.default_fee, sess.default_annual_fee, 0)::NUMERIC(12,2) AS total_applicable_fee,
  COALESCE(pay.paid_manual, 0)::NUMERIC(12,2) AS paid_manual,
  COALESCE(pay.paid_auto, 0)::NUMERIC(12,2) AS paid_auto,
  COALESCE(pay.total_paid, 0)::NUMERIC(12,2) AS total_paid,
  COALESCE(w.total_waived, 0)::NUMERIC(12,2) AS total_waived,
  CASE
    WHEN s.fee_payment_mode = 'auto' THEN s.legacy_arrears_amount::NUMERIC(12,2)
    ELSE GREATEST(
      0,
      COALESCE(fa.total_applicable_fee, c.default_fee, sess.default_annual_fee, 0)
        - COALESCE(pay.total_paid, 0)
        - COALESCE(w.total_waived, 0)
    )::NUMERIC(12,2)
  END AS outstanding_fee,
  CASE
    WHEN s.fee_payment_mode = 'auto' AND s.legacy_arrears_amount <= 0 THEN 'CLEARED'
    WHEN s.fee_payment_mode = 'auto' AND s.legacy_arrears_amount > 0 THEN 'PARTIALLY_PAID'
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
LEFT JOIN public.academic_sessions sess ON sess.id = s.session_id AND sess.maktab_id = s.maktab_id
LEFT JOIN LATERAL (
  SELECT fa0.id, fa0.total_applicable_fee
  FROM public.fee_accounts fa0
  WHERE fa0.maktab_id = s.maktab_id
    AND fa0.student_id = s.id
    AND fa0.session_id IS NOT DISTINCT FROM s.session_id
  ORDER BY fa0.updated_at DESC, fa0.created_at DESC
  LIMIT 1
) fa ON TRUE
LEFT JOIN (
  SELECT
    maktab_id,
    student_id,
    session_id,
    SUM(amount) FILTER (WHERE entry_source = 'manual') AS paid_manual,
    SUM(amount) FILTER (WHERE entry_source = 'auto_deduct') AS paid_auto,
    SUM(amount) AS total_paid
  FROM public.fee_payments
  GROUP BY maktab_id, student_id, session_id
) pay ON pay.maktab_id = s.maktab_id AND pay.student_id = s.id AND pay.session_id IS NOT DISTINCT FROM s.session_id
LEFT JOIN (
  SELECT maktab_id, student_id, session_id, SUM(amount) AS total_waived
  FROM public.fee_waivers
  WHERE status = 'approved'
  GROUP BY maktab_id, student_id, session_id
) w ON w.maktab_id = s.maktab_id AND w.student_id = s.id AND w.session_id IS NOT DISTINCT FROM s.session_id;

REVOKE ALL ON TABLE public.v_student_fee_balances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_student_fee_balances TO authenticated;

CREATE VIEW public.v_class_merit_rankings
WITH (security_invoker = true)
AS
WITH period_totals AS (
  SELECT
    maktab_id,
    session_id,
    COUNT(*) AS total_periods,
    SUM(COALESCE(manual_working_days, calculated_working_days))::NUMERIC(8,2) AS total_working_days
  FROM public.attendance_periods
  WHERE session_id IS NOT NULL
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
  WHERE ar.session_id IS NOT NULL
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
  WHERE sm.session_id IS NOT NULL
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
        THEN ROUND((COALESCE(sa.total_present_days, 0) / pt.total_working_days) * COALESCE(sess.attendance_max_marks, 100), 2)
      ELSE 0
    END::NUMERIC(8,2) AS attendance_marks,
    COALESCE(sess.attendance_max_marks, 100)::NUMERIC(8,2) AS attendance_max_marks,
    COALESCE(se.exam_obtained, 0) AS exam_obtained,
    CASE
      WHEN COALESCE(st.exam_max_marks, 0) > 0 THEN st.exam_max_marks
      ELSE COALESCE(sess.exam_max_marks, 200)
    END AS exam_max_marks,
    ROUND(
      COALESCE(se.exam_obtained, 0) +
      CASE
        WHEN COALESCE(pt.total_working_days, 0) > 0
          THEN (COALESCE(sa.total_present_days, 0) / pt.total_working_days) * COALESCE(sess.attendance_max_marks, 100)
        ELSE 0
      END,
      2
    )::NUMERIC(8,2) AS grand_total,
    ROUND(
      (CASE WHEN COALESCE(st.exam_max_marks, 0) > 0 THEN st.exam_max_marks ELSE COALESCE(sess.exam_max_marks, 200) END)
      + COALESCE(sess.attendance_max_marks, 100),
      2
    )::NUMERIC(8,2) AS grand_max_marks,
    COALESCE(fb.fee_status, 'DUE') AS fee_status,
    COALESCE(fb.outstanding_fee, 0)::NUMERIC(12,2) AS outstanding_fee,
    (
      s.session_id IS NOT NULL
      AND COALESCE(st.total_subjects, 0) > 0
      AND COALESCE(se.entered_subjects, 0) >= COALESCE(st.total_subjects, 0)
      AND (COALESCE(pt.total_periods, 0) = 0 OR COALESCE(sa.entered_periods, 0) >= COALESCE(pt.total_periods, 0))
    ) AS is_complete,
    (
      s.session_id IS NOT NULL
      AND COALESCE(fb.fee_status, 'DUE') IN ('CLEARED', 'WAIVED')
      AND COALESCE(st.total_subjects, 0) > 0
      AND COALESCE(se.entered_subjects, 0) >= COALESCE(st.total_subjects, 0)
      AND (COALESCE(pt.total_periods, 0) = 0 OR COALESCE(sa.entered_periods, 0) >= COALESCE(pt.total_periods, 0))
    ) AS is_ranking_eligible,
    COALESCE(aset.ranking_tie_strategy, 'competition') AS tie_strategy,
    COALESCE(aset.ranking_basis, 'grand_total') AS ranking_basis
  FROM public.students s
  LEFT JOIN public.academic_sessions sess ON sess.id = s.session_id AND sess.maktab_id = s.maktab_id
  LEFT JOIN public.v_student_fee_balances fb
    ON fb.maktab_id = s.maktab_id AND fb.session_id IS NOT DISTINCT FROM s.session_id AND fb.student_id = s.id
  LEFT JOIN public.application_settings aset ON aset.maktab_id = s.maktab_id
  LEFT JOIN period_totals pt ON pt.maktab_id = s.maktab_id AND pt.session_id = s.session_id
  LEFT JOIN student_att sa ON sa.maktab_id = s.maktab_id AND sa.session_id = s.session_id AND sa.student_id = s.id
  LEFT JOIN subject_totals st ON st.maktab_id = s.maktab_id AND st.session_id = s.session_id AND st.class_id = s.class_id
  LEFT JOIN student_exam se ON se.maktab_id = s.maktab_id AND se.session_id = s.session_id AND se.student_id = s.id
  WHERE s.status NOT IN ('archived', 'transferred', 'suspended')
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
    WHEN b.session_id IS NULL
      THEN 'No academic session assigned.'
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
      RANK() OVER (
        PARTITION BY b.maktab_id, b.session_id, b.class_id, b.is_ranking_eligible
        ORDER BY b.grand_total DESC
      )
    ELSE NULL
  END::INTEGER AS official_rank
FROM base b;

REVOKE ALL ON TABLE public.v_class_merit_rankings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_class_merit_rankings TO authenticated;

CREATE VIEW public.v_student_exam_summary
WITH (security_invoker = true)
AS
WITH base AS (
  SELECT
    er.maktab_id,
    er.session_id,
    er.class_id,
    er.exam_id,
    e.exam_type,
    e.exam_month,
    e.title AS exam_title,
    er.exam_date,
    er.exam_status,
    er.period_from_date,
    er.period_till_date,
    er.student_id,
    st.roll_number,
    st.full_name AS student_name,
    st.father_name,
    c.name AS class_name,
    COALESCE(er.session_name_snapshot, sess.name, 'No Session') AS session_name,
    er.quran_adayegi,
    er.quran_rawanee,
    er.quran_lehja,
    COALESCE(er.custom_quran_total, er.quran_total)::NUMERIC(6,2) AS quran_total,
    er.quran_max_total,
    COALESCE(er.custom_deeniyaat_total, er.deeniyaat_marks)::NUMERIC(6,2) AS deeniyaat_marks,
    er.deeniyaat_max_total,
    er.attendance_marks,
    er.attendance_max_total,
    er.attendance_present_days,
    er.attendance_working_days,
    er.attendance_sundays_count,
    er.attendance_months_breakdown,
    COALESCE(er.custom_grand_total, er.grand_total)::NUMERIC(6,2) AS grand_total,
    er.overall_max_total,
    CASE
      WHEN er.overall_max_total > 0
        THEN ROUND((COALESCE(er.custom_grand_total, er.grand_total) / er.overall_max_total) * 100, 2)
      ELSE 0
    END::NUMERIC(6,2) AS percentage,
    er.custom_scores,
    er.field_schema_snapshot,
    er.quran_syllabus_covered,
    er.deeniyaat_syllabus_covered,
    er.remarks,
    er.subject_remarks,
    COALESCE(fb.fee_status, 'DUE') AS fee_status,
    COALESCE(fb.outstanding_fee, 0)::NUMERIC(12,2) AS outstanding_fee,
    (
      er.exam_status = 'published'
      AND COALESCE(fb.fee_status, 'DUE') IN ('CLEARED', 'WAIVED')
    ) AS is_ranking_eligible
  FROM public.exam_results er
  JOIN public.exams e ON e.id = er.exam_id
  JOIN public.students st ON st.id = er.student_id
  JOIN public.classes c ON c.id = er.class_id
  LEFT JOIN public.academic_sessions sess ON sess.id = er.session_id
  LEFT JOIN public.v_student_fee_balances fb
    ON fb.maktab_id = er.maktab_id
   AND fb.session_id IS NOT DISTINCT FROM er.session_id
   AND fb.student_id = er.student_id
  WHERE st.status NOT IN ('archived', 'transferred', 'suspended')
)
SELECT
  b.*,
  CASE
    WHEN b.is_ranking_eligible THEN
      RANK() OVER (
        PARTITION BY b.maktab_id, b.session_id, b.class_id, b.exam_id, b.is_ranking_eligible
        ORDER BY b.grand_total DESC
      )::INTEGER
    ELSE NULL
  END AS official_rank
FROM base b;

REVOKE ALL ON TABLE public.v_student_exam_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_student_exam_summary TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. VERIFY & RESTORE DELETE RLS POLICY ON public.academic_sessions
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.academic_sessions TO authenticated;
REVOKE ALL ON TABLE public.academic_sessions FROM anon;

DROP POLICY IF EXISTS "academic_sessions_delete_maktab" ON public.academic_sessions;
CREATE POLICY "academic_sessions_delete_maktab"
  ON public.academic_sessions FOR DELETE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id));

-- -----------------------------------------------------------------------------
-- 6. ATOMIC EASY SESSION DELETE RPC (DETACHES OR REASSIGNS STUDENTS SAFELY)
-- Allows deleting empty OR student-linked OR currently active sessions cleanly:
-- - Promotes replacement non-archived session in the same Maktab if active was deleted
-- - Moves students to `p_target_session_id` (or `NULL` = "No Session")
-- - Preserves all students, fee_payments, fee_waivers, marks, and exam_results
-- - Never deletes records across Maktabs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_academic_session_with_detach(
  p_maktab_id UUID,
  p_session_id UUID,
  p_target_session_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session_maktab UUID;
  v_session_name TEXT;
  v_was_current BOOLEAN := FALSE;
  v_target_maktab UUID;
  v_target_status TEXT;
  v_student_rec RECORD;
  v_detached_students INTEGER := 0;
  v_deleted_count INTEGER := 0;
  v_next_active_id UUID := NULL;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: valid authenticated session required.';
  END IF;

  IF p_maktab_id IS NULL OR NOT public.is_maktab_admin_for(p_maktab_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required for Maktab %.', p_maktab_id;
  END IF;

  SELECT maktab_id, name, is_current
  INTO v_session_maktab, v_session_name, v_was_current
  FROM public.academic_sessions
  WHERE id = p_session_id;

  IF v_session_maktab IS NULL OR v_session_maktab <> p_maktab_id THEN
    RAISE EXCEPTION 'Academic session not found in Maktab %.', p_maktab_id;
  END IF;

  IF p_target_session_id IS NOT NULL THEN
    IF p_target_session_id = p_session_id THEN
      RAISE EXCEPTION 'Replacement session cannot be the same as the deleted session.';
    END IF;
    SELECT maktab_id, status
    INTO v_target_maktab, v_target_status
    FROM public.academic_sessions
    WHERE id = p_target_session_id;

    IF v_target_maktab IS NULL OR v_target_maktab <> p_maktab_id THEN
      RAISE EXCEPTION 'Target session does not belong to Maktab %.', p_maktab_id;
    END IF;
    IF v_target_status = 'archived' THEN
      RAISE EXCEPTION 'Cannot reassign students to an archived session.';
    END IF;
  END IF;

  PERFORM set_config('app.allow_session_detach', 'on', true);

  -- Move students (either to target session OR detach to NULL = "No Session")
  IF p_target_session_id IS NULL THEN
    UPDATE public.students
    SET session_id = NULL, updated_at = NOW()
    WHERE maktab_id = p_maktab_id
      AND session_id = p_session_id;
    GET DIAGNOSTICS v_detached_students = ROW_COUNT;
  ELSE
    FOR v_student_rec IN
      SELECT id, class_id, roll_number, status
      FROM public.students
      WHERE maktab_id = p_maktab_id
        AND session_id = p_session_id
      ORDER BY created_at ASC
    LOOP
      IF v_student_rec.status = 'active' AND EXISTS (
        SELECT 1 FROM public.students other_st
        WHERE other_st.maktab_id = p_maktab_id
          AND other_st.session_id = p_target_session_id
          AND other_st.class_id = v_student_rec.class_id
          AND other_st.status = 'active'
          AND LOWER(TRIM(other_st.roll_number)) = LOWER(TRIM(v_student_rec.roll_number))
      ) THEN
        RAISE EXCEPTION 'Roll number "%" in target session is already occupied by an active student. Detach to "No Session" or change conflicting roll numbers first.', v_student_rec.roll_number;
      END IF;

      UPDATE public.students
      SET session_id = p_target_session_id, updated_at = NOW()
      WHERE id = v_student_rec.id AND maktab_id = p_maktab_id;

      IF NOT EXISTS (
        SELECT 1 FROM public.fee_accounts fa_t
        WHERE fa_t.maktab_id = p_maktab_id
          AND fa_t.session_id = p_target_session_id
          AND fa_t.student_id = v_student_rec.id
      ) THEN
        UPDATE public.fee_accounts
        SET session_id = p_target_session_id, updated_at = NOW()
        WHERE maktab_id = p_maktab_id
          AND session_id = p_session_id
          AND student_id = v_student_rec.id;
      END IF;

      v_detached_students := v_detached_students + 1;
    END LOOP;
  END IF;

  -- Preserve snapshot session name on exam_results & history, and detach FKs to NULL safely
  UPDATE public.exam_results
  SET session_name_snapshot = COALESCE(session_name_snapshot, v_session_name),
      session_id = NULL,
      updated_at = NOW()
  WHERE maktab_id = p_maktab_id AND session_id = p_session_id;

  UPDATE public.student_class_history
  SET session_name = COALESCE(NULLIF(session_name, ''), v_session_name),
      session_id = NULL
  WHERE maktab_id = p_maktab_id AND session_id = p_session_id;

  UPDATE public.student_class_history
  SET to_session_name = COALESCE(NULLIF(to_session_name, ''), v_session_name),
      to_session_id = NULL
  WHERE maktab_id = p_maktab_id AND to_session_id = p_session_id;

  UPDATE public.fee_payments SET session_id = NULL WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.fee_waivers SET session_id = NULL, updated_at = NOW() WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.fee_accounts SET session_id = NULL, updated_at = NOW() WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.expenses SET session_id = NULL, updated_at = NOW() WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.attendance_records SET session_id = NULL, updated_at = NOW() WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.attendance_periods SET session_id = NULL, updated_at = NOW() WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.holidays SET session_id = NULL WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.examination_groups SET session_id = NULL, updated_at = NOW() WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.subjects SET session_id = NULL, updated_at = NOW() WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.student_marks SET session_id = NULL, updated_at = NOW() WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.examination_results SET session_id = NULL WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.class_syllabi SET session_id = NULL, updated_at = NOW() WHERE maktab_id = p_maktab_id AND session_id = p_session_id;
  UPDATE public.exams SET session_id = NULL, updated_at = NOW() WHERE maktab_id = p_maktab_id AND session_id = p_session_id;

  DELETE FROM public.academic_sessions
  WHERE id = p_session_id AND maktab_id = p_maktab_id;
  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

  IF v_deleted_count = 0 THEN
    RAISE EXCEPTION 'Academic session could not be deleted (0 rows affected).';
  END IF;

  -- Safe fallback if deleted session was active in this Maktab
  IF v_was_current THEN
    IF p_target_session_id IS NOT NULL THEN
      v_next_active_id := p_target_session_id;
    ELSE
      SELECT id INTO v_next_active_id
      FROM public.academic_sessions
      WHERE maktab_id = p_maktab_id
        AND status <> 'archived'
      ORDER BY start_date DESC, created_at DESC
      LIMIT 1;
    END IF;

    IF v_next_active_id IS NOT NULL THEN
      UPDATE public.academic_sessions
      SET is_current = TRUE, status = 'active', updated_at = NOW()
      WHERE id = v_next_active_id AND maktab_id = p_maktab_id;
    END IF;
  END IF;

  INSERT INTO public.audit_logs (actor_id, maktab_id, action, entity_type, entity_id, details)
  VALUES (
    (SELECT auth.uid()),
    p_maktab_id,
    'SESSION_DELETED',
    'academic_session',
    p_session_id::TEXT,
    jsonb_build_object(
      'name', v_session_name,
      'detachedStudentsCount', v_detached_students,
      'targetSessionId', p_target_session_id,
      'nextActiveSessionId', v_next_active_id
    )
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'deletedId', p_session_id,
    'detachedStudentsCount', v_detached_students,
    'nextActiveSessionId', v_next_active_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_academic_session_with_detach(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_academic_session_with_detach(UUID, UUID, UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. NULL-SAFE fee_accounts LOOKUP/UPSERT FOR "NO SESSION" STUDENTS
-- Ensures run_incoming_auto_collections and save_student_fee_plan work cleanly
-- even when student.session_id IS NULL (detached to "No Session").
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_incoming_auto_collections(
  p_maktab_id UUID,
  p_up_to_month TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current_ist_month TEXT;
  v_target_month TEXT;
  v_st RECORD;
  v_start_date DATE;
  v_end_date DATE;
  v_iter_date DATE;
  v_month_key TEXT;
  v_covered_from DATE;
  v_covered_till DATE;
  v_pay_date DATE;
  v_fee_amount NUMERIC(10,2);
  v_account_id UUID;
  v_receipt TEXT;
  v_months_checked INTEGER := 0;
  v_payments_posted INTEGER := 0;
  v_amount_posted NUMERIC(12,2) := 0;
  v_skipped_existing INTEGER := 0;
  v_missing_fee_amount INTEGER := 0;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: valid authenticated session required.';
  END IF;

  IF NOT public.is_maktab_admin_for(p_maktab_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required for maktab %.', p_maktab_id;
  END IF;

  v_current_ist_month := to_char(timezone('Asia/Kolkata', NOW()), 'YYYY-MM');
  v_target_month := COALESCE(NULLIF(TRIM(p_up_to_month), ''), v_current_ist_month);

  IF v_target_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'Invalid month "%". Expected YYYY-MM.', v_target_month;
  END IF;

  IF v_target_month > v_current_ist_month THEN
    RAISE EXCEPTION 'Cannot auto-collect future month "%" (current Asia/Kolkata month is "%").',
      v_target_month, v_current_ist_month;
  END IF;

  v_end_date := to_date(v_target_month || '-01', 'YYYY-MM-DD');

  FOR v_st IN
    SELECT
      s.id,
      s.session_id,
      s.class_id,
      s.student_code,
      s.auto_start_month,
      COALESCE(s.auto_deduct_day, 1) AS auto_deduct_day,
      COALESCE(s.monthly_fee_amount, c.default_fee, 0)::NUMERIC(10,2) AS fee_amount
    FROM public.students s
    JOIN public.classes c ON c.id = s.class_id
    WHERE s.maktab_id = p_maktab_id
      AND s.status = 'active'
      AND (s.fee_payment_mode = 'auto' OR s.auto_deduct_fee = TRUE)
  LOOP
    v_fee_amount := v_st.fee_amount;
    IF v_fee_amount <= 0 THEN
      v_missing_fee_amount := v_missing_fee_amount + 1;
      CONTINUE;
    END IF;

    v_start_date := to_date(COALESCE(v_st.auto_start_month, v_current_ist_month) || '-01', 'YYYY-MM-DD');
    IF v_start_date > v_end_date THEN
      CONTINUE;
    END IF;

    SELECT id INTO v_account_id
    FROM public.fee_accounts
    WHERE maktab_id = p_maktab_id
      AND session_id IS NOT DISTINCT FROM v_st.session_id
      AND student_id = v_st.id
    ORDER BY updated_at DESC, created_at DESC
    LIMIT 1;

    IF v_account_id IS NULL THEN
      INSERT INTO public.fee_accounts (maktab_id, session_id, student_id, total_applicable_fee)
      VALUES (p_maktab_id, v_st.session_id, v_st.id, v_fee_amount)
      RETURNING id INTO v_account_id;
    ELSE
      UPDATE public.fee_accounts
      SET total_applicable_fee = v_fee_amount, updated_at = NOW()
      WHERE id = v_account_id
        AND total_applicable_fee IS DISTINCT FROM v_fee_amount;
    END IF;

    v_iter_date := v_start_date;
    WHILE v_iter_date <= v_end_date LOOP
      v_months_checked := v_months_checked + 1;
      v_month_key := to_char(v_iter_date, 'YYYY-MM');

      IF EXISTS (
        SELECT 1 FROM public.fee_payments
        WHERE maktab_id = p_maktab_id
          AND student_id = v_st.id
          AND fee_month = v_month_key
          AND entry_source = 'auto_deduct'
      ) THEN
        v_skipped_existing := v_skipped_existing + 1;
      ELSE
        v_covered_from := v_iter_date;
        v_covered_till := (v_iter_date + INTERVAL '1 month' - INTERVAL '1 day')::DATE;
        v_pay_date := LEAST(v_covered_from + (v_st.auto_deduct_day - 1), v_covered_till);
        v_receipt := 'AUTO-' || replace(v_month_key, '-', '') || '-' || v_st.student_code;

        INSERT INTO public.fee_payments (
          maktab_id, fee_account_id, session_id, student_id,
          receipt_number, amount, payment_date, payment_method,
          entry_type, entry_source, fee_month,
          covered_from_date, covered_till_date, notes, recorded_by
        )
        VALUES (
          p_maktab_id, v_account_id, v_st.session_id, v_st.id,
          v_receipt, v_fee_amount, v_pay_date, 'other',
          'payment', 'auto_deduct', v_month_key,
          v_covered_from, v_covered_till,
          'Standing monthly auto-collection for ' || v_month_key,
          (SELECT auth.uid())
        );

        v_payments_posted := v_payments_posted + 1;
        v_amount_posted := v_amount_posted + v_fee_amount;
      END IF;

      v_iter_date := (v_iter_date + INTERVAL '1 month')::DATE;
    END LOOP;
  END LOOP;

  IF v_payments_posted > 0 THEN
    INSERT INTO public.audit_logs (actor_id, maktab_id, action, entity_type, entity_id, details)
    VALUES (
      (SELECT auth.uid()),
      p_maktab_id,
      'RUN_INCOMING_AUTO_COLLECTIONS',
      'fee_payments',
      v_target_month,
      jsonb_build_object(
        'up_to_month', v_target_month,
        'months_checked', v_months_checked,
        'payments_posted', v_payments_posted,
        'amount_posted', v_amount_posted,
        'skipped_existing', v_skipped_existing,
        'missing_fee_amount', v_missing_fee_amount
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'up_to_month', v_target_month,
    'current_ist_month', v_current_ist_month,
    'months_checked', v_months_checked,
    'payments_posted', v_payments_posted,
    'amount_posted', v_amount_posted,
    'skipped_existing', v_skipped_existing,
    'missing_fee_amount', v_missing_fee_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_incoming_auto_collections(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_incoming_auto_collections(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_student_fee_plan(
  p_student_id UUID,
  p_fee_payment_mode TEXT,
  p_monthly_fee_amount NUMERIC,
  p_auto_start_month TEXT DEFAULT NULL,
  p_auto_deduct_day INTEGER DEFAULT 1,
  p_fee_pending_from_date DATE DEFAULT NULL,
  p_fee_pending_till_date DATE DEFAULT NULL,
  p_legacy_arrears_amount NUMERIC DEFAULT 0,
  p_applicable_fee_total NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_maktab_id UUID;
  v_session_id UUID;
  v_status TEXT;
  v_class_default NUMERIC(10,2);
  v_mode TEXT;
  v_applicable NUMERIC(12,2);
  v_auto_result JSONB := NULL;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: valid authenticated session required.';
  END IF;

  SELECT s.maktab_id, s.session_id, s.status, COALESCE(c.default_fee, 0)
  INTO v_maktab_id, v_session_id, v_status, v_class_default
  FROM public.students s
  JOIN public.classes c ON c.id = s.class_id
  WHERE s.id = p_student_id;

  IF v_maktab_id IS NULL THEN
    RAISE EXCEPTION 'Student not found.';
  END IF;

  IF NOT public.is_maktab_admin_for(v_maktab_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required for maktab %.', v_maktab_id;
  END IF;

  v_mode := CASE WHEN p_fee_payment_mode = 'auto' THEN 'auto' ELSE 'monthly' END;

  UPDATE public.students
  SET
    fee_payment_mode = v_mode,
    auto_deduct_fee = (v_mode = 'auto'),
    monthly_fee_amount = p_monthly_fee_amount,
    auto_start_month = CASE WHEN v_mode = 'auto' THEN p_auto_start_month ELSE NULL END,
    auto_deduct_day = GREATEST(1, LEAST(28, COALESCE(p_auto_deduct_day, 1))),
    fee_pending_from_date = CASE WHEN v_mode = 'monthly' THEN p_fee_pending_from_date ELSE NULL END,
    fee_pending_till_date = CASE WHEN v_mode = 'monthly' THEN p_fee_pending_till_date ELSE NULL END,
    legacy_arrears_amount = CASE WHEN v_mode = 'auto' THEN GREATEST(0, COALESCE(p_legacy_arrears_amount, 0)) ELSE legacy_arrears_amount END,
    updated_at = NOW()
  WHERE id = p_student_id AND maktab_id = v_maktab_id;

  v_applicable := GREATEST(
    0,
    COALESCE(p_applicable_fee_total, p_monthly_fee_amount, v_class_default, 0)
  );

  UPDATE public.fee_accounts
  SET total_applicable_fee = v_applicable,
      updated_at = NOW()
  WHERE maktab_id = v_maktab_id
    AND student_id = p_student_id
    AND session_id IS NOT DISTINCT FROM v_session_id;

  IF NOT FOUND THEN
    INSERT INTO public.fee_accounts (maktab_id, session_id, student_id, total_applicable_fee)
    VALUES (v_maktab_id, v_session_id, p_student_id, v_applicable);
  END IF;

  IF v_mode = 'auto' AND v_status = 'active' THEN
    v_auto_result := public.run_incoming_auto_collections(v_maktab_id, NULL);
  END IF;

  INSERT INTO public.audit_logs (actor_id, maktab_id, action, entity_type, entity_id, details)
  VALUES (
    (SELECT auth.uid()),
    v_maktab_id,
    'SAVE_STUDENT_FEE_PLAN',
    'student',
    p_student_id::TEXT,
    jsonb_build_object(
      'fee_payment_mode', v_mode,
      'monthly_fee_amount', p_monthly_fee_amount,
      'applicable_fee_total', v_applicable,
      'auto_start_month', p_auto_start_month,
      'auto_result', v_auto_result
    )
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'maktabId', v_maktab_id,
    'sessionId', v_session_id,
    'applicableFeeTotal', v_applicable,
    'autoResult', v_auto_result
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_student_fee_plan(UUID, TEXT, NUMERIC, TEXT, INTEGER, DATE, DATE, NUMERIC, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_student_fee_plan(UUID, TEXT, NUMERIC, TEXT, INTEGER, DATE, DATE, NUMERIC, NUMERIC) TO authenticated;
