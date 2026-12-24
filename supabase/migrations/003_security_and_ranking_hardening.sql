-- =============================================================================
-- AHLUS SUNNAH WAL JAMAT — MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 003: Security Hardening, Append-Only Ledgers & Server-Enforced Ranking
-- Additive and idempotent: safe to run on a fresh DB after 001 & 002 or existing DB.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. HARDEN HELPER FUNCTIONS (explicit search_path to prevent hijacking)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_active = TRUE
      AND role IN ('super_admin', 'admin')
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. PRIVILEGE-ESCALATION PROTECTION ON PROFILES
-- Prevent non-admin users from modifying their own role or is_active flag,
-- and disallow self-service admin insertion.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_active IS DISTINCT FROM OLD.is_active)
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: only an active administrator may change role or active status.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_prevent_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_prevent_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- Explicitly ensure anon has no access to public tables
REVOKE ALL ON TABLE
  public.profiles,
  public.application_settings,
  public.academic_sessions,
  public.classes,
  public.students,
  public.student_photos,
  public.attendance_periods,
  public.holidays,
  public.attendance_records,
  public.examination_groups,
  public.subjects,
  public.student_marks,
  public.examination_results,
  public.fee_accounts,
  public.fee_payments,
  public.fee_waivers,
  public.audit_logs
FROM anon;

-- -----------------------------------------------------------------------------
-- 3. APPEND-ONLY ENFORCEMENT FOR FINANCIAL LEDGER & AUDIT LOGS
-- Defense-in-depth beyond RLS: even privileged direct SQL cannot silently
-- overwrite or delete fee payment history or audit logs.
-- Corrections MUST be recorded as reversal/correction rows or fee waivers.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Table "%" is append-only. % operations are prohibited; record a reversal or adjustment entry instead.',
    TG_TABLE_NAME, TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_fee_payments_append_only ON public.fee_payments;
CREATE TRIGGER trg_fee_payments_append_only
  BEFORE UPDATE OR DELETE ON public.fee_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_append_only();

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_append_only();

-- Prevent duplicate reversals of the same payment
CREATE UNIQUE INDEX IF NOT EXISTS idx_single_reversal_per_payment
  ON public.fee_payments (corrects_payment_id)
  WHERE corrects_payment_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 4. ENSURE student-photos BUCKET REMAINS PRIVATE
-- -----------------------------------------------------------------------------
UPDATE storage.buckets
SET public = FALSE
WHERE id = 'student-photos';

-- -----------------------------------------------------------------------------
-- 5. SERVER-ENFORCED FEE BALANCE & AUTOMATIC MERIT RANKING VIEW + RPC
-- Uses security_invoker = true so caller RLS policies are always enforced.
-- Never trusts a client-submitted rank or fee balance.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_student_fee_balances
WITH (security_invoker = true)
AS
SELECT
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
JOIN public.classes c ON c.id = s.class_id
JOIN public.academic_sessions sess ON sess.id = s.session_id
LEFT JOIN public.fee_accounts fa
  ON fa.session_id = s.session_id AND fa.student_id = s.id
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

-- Server-enforced class merit ranking view (live fee balances + live marks/attendance)
CREATE OR REPLACE VIEW public.v_class_merit_rankings
WITH (security_invoker = true)
AS
WITH period_totals AS (
  SELECT
    session_id,
    COUNT(*) AS total_periods,
    SUM(COALESCE(manual_working_days, calculated_working_days))::NUMERIC(8,2) AS total_working_days
  FROM public.attendance_periods
  GROUP BY session_id
),
student_att AS (
  SELECT
    ar.session_id,
    ar.student_id,
    COUNT(*) FILTER (WHERE ar.present_days IS NOT NULL) AS entered_periods,
    COALESCE(SUM(ar.present_days), 0)::NUMERIC(8,2) AS total_present_days
  FROM public.attendance_records ar
  GROUP BY ar.session_id, ar.student_id
),
subject_totals AS (
  SELECT
    s.session_id,
    c.id AS class_id,
    COUNT(sub.id) AS total_subjects,
    COALESCE(SUM(sub.max_marks), 0)::NUMERIC(8,2) AS exam_max_marks
  FROM public.classes c
  CROSS JOIN public.academic_sessions s
  LEFT JOIN public.subjects sub
    ON sub.session_id = s.id
   AND sub.is_active = TRUE
   AND (sub.class_id IS NULL OR sub.class_id = c.id)
  GROUP BY s.session_id, c.id
),
student_exam AS (
  SELECT
    sm.session_id,
    sm.student_id,
    COUNT(*) FILTER (WHERE sm.is_absent = TRUE OR sm.obtained_marks IS NOT NULL) AS entered_subjects,
    COALESCE(SUM(CASE WHEN sm.is_absent THEN 0 ELSE COALESCE(sm.obtained_marks, 0) END), 0)::NUMERIC(8,2) AS exam_obtained
  FROM public.student_marks sm
  JOIN public.subjects sub ON sub.id = sm.subject_id AND sub.is_active = TRUE
  GROUP BY sm.session_id, sm.student_id
),
settings_row AS (
  SELECT ranking_tie_strategy, ranking_basis
  FROM public.application_settings
  ORDER BY updated_at DESC
  LIMIT 1
),
base AS (
  SELECT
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
    COALESCE((SELECT ranking_tie_strategy FROM settings_row), 'competition') AS tie_strategy,
    COALESCE((SELECT ranking_basis FROM settings_row), 'grand_total') AS ranking_basis
  FROM public.students s
  JOIN public.academic_sessions sess ON sess.id = s.session_id
  JOIN public.v_student_fee_balances fb
    ON fb.session_id = s.session_id AND fb.student_id = s.id
  LEFT JOIN period_totals pt ON pt.session_id = s.session_id
  LEFT JOIN student_att sa ON sa.session_id = s.session_id AND sa.student_id = s.id
  LEFT JOIN subject_totals st ON st.session_id = s.session_id AND st.class_id = s.class_id
  LEFT JOIN student_exam se ON se.session_id = s.session_id AND se.student_id = s.id
  WHERE s.status NOT IN ('archived', 'transferred')
)
SELECT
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
          PARTITION BY b.session_id, b.class_id, b.is_ranking_eligible
          ORDER BY (
            CASE b.ranking_basis
              WHEN 'exam_total' THEN b.exam_obtained
              WHEN 'percentage' THEN CASE WHEN b.grand_max_marks > 0 THEN (b.grand_total / b.grand_max_marks) * 100 ELSE 0 END
              ELSE b.grand_total
            END
          ) DESC
        )
        WHEN 'ordinal' THEN ROW_NUMBER() OVER (
          PARTITION BY b.session_id, b.class_id, b.is_ranking_eligible
          ORDER BY (
            CASE b.ranking_basis
              WHEN 'exam_total' THEN b.exam_obtained
              WHEN 'percentage' THEN CASE WHEN b.grand_max_marks > 0 THEN (b.grand_total / b.grand_max_marks) * 100 ELSE 0 END
              ELSE b.grand_total
            END
          ) DESC, b.roll_number ASC
        )
        ELSE RANK() OVER (
          PARTITION BY b.session_id, b.class_id, b.is_ranking_eligible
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
