-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 007: Manual Exam Date, Exam Status (draft/published/pending),
--                Period (From->Till) & Multi-Month Attendance Calculator
-- Additive & idempotent. Safe to run after 001 -> 002 -> 003 -> 004 -> 005 -> 006.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ADD COLUMNS TO public.exams
-- -----------------------------------------------------------------------------
ALTER TABLE public.exams
  ADD COLUMN IF NOT EXISTS exam_status TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS period_from_date DATE,
  ADD COLUMN IF NOT EXISTS period_till_date DATE;

ALTER TABLE public.exams DROP CONSTRAINT IF EXISTS exams_exam_status_check;
ALTER TABLE public.exams
  ADD CONSTRAINT exams_exam_status_check
  CHECK (exam_status IN ('draft', 'published', 'pending'));

ALTER TABLE public.exams DROP CONSTRAINT IF EXISTS exams_period_range_check;
ALTER TABLE public.exams
  ADD CONSTRAINT exams_period_range_check
  CHECK (period_till_date IS NULL OR period_from_date IS NULL OR period_till_date >= period_from_date);

-- -----------------------------------------------------------------------------
-- 2. ADD COLUMNS TO public.exam_results
-- -----------------------------------------------------------------------------
ALTER TABLE public.exam_results
  ADD COLUMN IF NOT EXISTS exam_date DATE,
  ADD COLUMN IF NOT EXISTS exam_status TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS period_from_date DATE,
  ADD COLUMN IF NOT EXISTS period_till_date DATE,
  ADD COLUMN IF NOT EXISTS attendance_present_days INTEGER,
  ADD COLUMN IF NOT EXISTS attendance_working_days INTEGER,
  ADD COLUMN IF NOT EXISTS attendance_sundays_count INTEGER,
  ADD COLUMN IF NOT EXISTS attendance_months_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_exam_status_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_exam_status_check
  CHECK (exam_status IN ('draft', 'published', 'pending'));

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

-- -----------------------------------------------------------------------------
-- 3. SERVER-SIDE ATTENDANCE MARKS INTEGRITY TRIGGER
-- Recomputes attendance_marks strictly on the server whenever a multi-month
-- breakdown is supplied so tampered client marks cannot bypass calculation.
-- Legacy rows with empty attendance_months_breakdown = '[]' are preserved.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_exam_attendance_calculation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF jsonb_array_length(COALESCE(NEW.attendance_months_breakdown, '[]'::jsonb)) > 0 THEN
    IF NEW.attendance_working_days IS NULL OR NEW.attendance_working_days <= 0 THEN
      RAISE EXCEPTION 'attendance_working_days must be greater than 0 when attendance_months_breakdown is provided.';
    END IF;
    IF NEW.attendance_present_days IS NULL
       OR NEW.attendance_present_days < 0
       OR NEW.attendance_present_days > NEW.attendance_working_days THEN
      RAISE EXCEPTION 'attendance_present_days (%) must be between 0 and attendance_working_days (%).',
        NEW.attendance_present_days, NEW.attendance_working_days;
    END IF;
    NEW.attendance_marks := ROUND(
      (NEW.attendance_present_days::numeric / NEW.attendance_working_days::numeric) * 100,
      2
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_exam_results_attendance_calc ON public.exam_results;
CREATE TRIGGER trg_exam_results_attendance_calc
  BEFORE INSERT OR UPDATE ON public.exam_results
  FOR EACH ROW EXECUTE FUNCTION public.enforce_exam_attendance_calculation();

-- -----------------------------------------------------------------------------
-- 4. UPDATE v_student_exam_summary (security_invoker = true, anon revoked)
-- Exposes 007 fields & returns NULL rank when ineligible OR exam_status <> 'published'.
-- -----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.v_student_exam_summary;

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
    sess.name AS session_name,
    er.quran_adayegi,
    er.quran_rawanee,
    er.quran_lehja,
    er.quran_total,
    er.deeniyaat_marks,
    er.attendance_marks,
    er.attendance_present_days,
    er.attendance_working_days,
    er.attendance_sundays_count,
    er.attendance_months_breakdown,
    er.grand_total,
    ROUND((er.grand_total / 300.0) * 100, 2)::NUMERIC(6,2) AS percentage,
    er.quran_syllabus_covered,
    er.deeniyaat_syllabus_covered,
    er.remarks,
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
  JOIN public.academic_sessions sess ON sess.id = er.session_id
  LEFT JOIN public.v_student_fee_balances fb
    ON fb.maktab_id = er.maktab_id
   AND fb.session_id = er.session_id
   AND fb.student_id = er.student_id
  WHERE st.status NOT IN ('archived', 'transferred')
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
ALTER VIEW public.v_student_exam_summary SET (security_invoker = true);
