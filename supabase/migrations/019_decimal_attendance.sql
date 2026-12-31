-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 019: Decimal Attendance Support (NUMERIC Columns & Views)
-- Additive & idempotent. Safe to run after 001 -> ... -> 018.
-- Enables half-day and arbitrary decimal attendance counts (e.g. 28.5 days)
-- on attendance_periods.manual_working_days and exam_results attendance totals.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. DROP DEPENDENT VIEWS BEFORE ALTERING REFERENCED COLUMN TYPES
-- -----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.v_student_exam_summary;
DROP VIEW IF EXISTS public.v_class_merit_rankings;

-- -----------------------------------------------------------------------------
-- 2. WIDEN ATTENDANCE DAY COLUMNS FROM INTEGER TO NUMERIC
-- public.attendance_records.present_days is already NUMERIC(5,2) from 001.
-- Preserve existing non-negative and upper-bound CHECK constraints cleanly.
-- -----------------------------------------------------------------------------
ALTER TABLE public.attendance_periods
  ALTER COLUMN manual_working_days TYPE NUMERIC(6,2)
  USING manual_working_days::NUMERIC(6,2);

ALTER TABLE public.exam_results
  ALTER COLUMN attendance_present_days TYPE NUMERIC(8,2)
  USING attendance_present_days::NUMERIC(8,2),
  ALTER COLUMN attendance_working_days TYPE NUMERIC(8,2)
  USING attendance_working_days::NUMERIC(8,2);

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_att_present_nonneg_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_att_present_nonneg_check
  CHECK (attendance_present_days IS NULL OR attendance_present_days >= 0);

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_att_working_nonneg_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_att_working_nonneg_check
  CHECK (attendance_working_days IS NULL OR attendance_working_days >= 0);

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_att_bounds_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_att_bounds_check
  CHECK (
    attendance_present_days IS NULL
    OR attendance_working_days IS NULL
    OR attendance_present_days <= attendance_working_days
  );

-- -----------------------------------------------------------------------------
-- 3. RECREATE VIEWS WITH LATEST 017 SECURITY_INVOKER & SCHEMA PARITY
-- -----------------------------------------------------------------------------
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
