-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 008: Customizable Exam Fields & Modern Marksheet Schema
-- Additive & idempotent. Safe to run after 001 -> 002 -> 003 -> 004 -> 005 -> 006 -> 007.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. CUSTOM EXAM FIELD TEMPLATES (per-Maktab default or per-class scope_key)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exam_field_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  maktab_id UUID NOT NULL REFERENCES public.maktabs(id) ON DELETE CASCADE,
  scope_key TEXT NOT NULL DEFAULT 'default', -- 'default' or class UUID text
  quran_fields JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(quran_fields) = 'array'),
  deeniyaat_fields JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(deeniyaat_fields) = 'array'),
  attendance_label TEXT NOT NULL DEFAULT 'Attendance',
  attendance_max_marks NUMERIC(6,2) NOT NULL DEFAULT 100 CHECK (attendance_max_marks > 0),
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_exam_field_template_scope UNIQUE (maktab_id, scope_key)
);

DROP TRIGGER IF EXISTS trg_exam_field_templates_updated_at ON public.exam_field_templates;
CREATE TRIGGER trg_exam_field_templates_updated_at
  BEFORE UPDATE ON public.exam_field_templates
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.exam_field_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.exam_field_templates FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.exam_field_templates TO authenticated;

DROP POLICY IF EXISTS "exam_field_templates_select_maktab" ON public.exam_field_templates;
CREATE POLICY "exam_field_templates_select_maktab" ON public.exam_field_templates
  FOR SELECT TO authenticated USING (public.can_access_maktab(maktab_id));

DROP POLICY IF EXISTS "exam_field_templates_insert_maktab" ON public.exam_field_templates;
CREATE POLICY "exam_field_templates_insert_maktab" ON public.exam_field_templates
  FOR INSERT TO authenticated WITH CHECK (public.is_maktab_admin_for(maktab_id));

DROP POLICY IF EXISTS "exam_field_templates_update_maktab" ON public.exam_field_templates;
CREATE POLICY "exam_field_templates_update_maktab" ON public.exam_field_templates
  FOR UPDATE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id))
  WITH CHECK (public.is_maktab_admin_for(maktab_id));

DROP POLICY IF EXISTS "exam_field_templates_delete_maktab" ON public.exam_field_templates;
CREATE POLICY "exam_field_templates_delete_maktab" ON public.exam_field_templates
  FOR DELETE TO authenticated USING (public.is_maktab_admin_for(maktab_id));

-- -----------------------------------------------------------------------------
-- 2. EXTEND public.exam_results FOR CUSTOM SCORES & SCHEMA SNAPSHOTS
-- 005 fixed columns (quran_adayegi 0..50, quran_rawanee 0..30, quran_lehja 0..20,
-- deeniyaat_marks 0..100) stay untouched for backwards compatibility; custom
-- field scores & variable max totals are stored safely in custom_* columns.
-- -----------------------------------------------------------------------------
ALTER TABLE public.exam_results
  ADD COLUMN IF NOT EXISTS custom_scores JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS field_schema_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS quran_max_total NUMERIC(6,2) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS deeniyaat_max_total NUMERIC(6,2) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS attendance_max_total NUMERIC(6,2) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS overall_max_total NUMERIC(6,2) NOT NULL DEFAULT 300,
  ADD COLUMN IF NOT EXISTS custom_quran_total NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS custom_deeniyaat_total NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS custom_grand_total NUMERIC(6,2);

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_custom_scores_obj_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_custom_scores_obj_check CHECK (jsonb_typeof(custom_scores) = 'object');

ALTER TABLE public.exam_results DROP CONSTRAINT IF EXISTS exam_results_field_snapshot_arr_check;
ALTER TABLE public.exam_results
  ADD CONSTRAINT exam_results_field_snapshot_arr_check CHECK (jsonb_typeof(field_schema_snapshot) = 'array');

-- Allow Maktab Admins / Super Admin to delete an individual exam result
-- (fee_payments and audit_logs remain strictly append-only)
DROP POLICY IF EXISTS "exam_results_delete_maktab" ON public.exam_results;
CREATE POLICY "exam_results_delete_maktab" ON public.exam_results
  FOR DELETE TO authenticated USING (public.is_maktab_admin_for(maktab_id));

-- -----------------------------------------------------------------------------
-- 3. UPDATE v_student_exam_summary WITH CUSTOM FIELDS & VARIABLE MAX TOTALS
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
