-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 011: Suspended Student Status, Suspension Reason & Per-Subject Remarks
-- Additive & idempotent. Safe to run after 001 -> ... -> 010.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ADD 'suspended' STATUS & suspension_reason TO public.students
-- -----------------------------------------------------------------------------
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
  ADD COLUMN IF NOT EXISTS suspension_reason TEXT;

-- -----------------------------------------------------------------------------
-- 2. ADD PER-SUBJECT / COMPONENT REMARKS JSONB TO public.exam_results
-- -----------------------------------------------------------------------------
ALTER TABLE public.exam_results
  ADD COLUMN IF NOT EXISTS subject_remarks JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_subject_remarks_obj_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_subject_remarks_obj_check
  CHECK (jsonb_typeof(subject_remarks) = 'object');

-- -----------------------------------------------------------------------------
-- 3. EXCLUDE suspended STUDENTS FROM ACTIVE OVERVIEW STATS & RANKINGS VIEWS
-- Preserve security_invoker = true & revoke anon access explicitly.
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
  FROM public.students WHERE status NOT IN ('archived', 'transferred', 'suspended') GROUP BY maktab_id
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

REVOKE ALL ON TABLE public.v_maktab_overview_stats FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.v_maktab_overview_stats TO authenticated;

DROP VIEW IF EXISTS public.v_class_merit_rankings;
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
  JOIN public.academic_sessions sess ON sess.id = er.session_id
  LEFT JOIN public.v_student_fee_balances fb
    ON fb.maktab_id = er.maktab_id
   AND fb.session_id = er.session_id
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
