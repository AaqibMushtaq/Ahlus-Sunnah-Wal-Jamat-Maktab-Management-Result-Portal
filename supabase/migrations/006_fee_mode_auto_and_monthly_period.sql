-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 006: Fee Payment Mode (monthly vs auto), Pending From->Till Dates
--                & Idempotent Incoming-Month Auto-Collection (Asia/Kolkata)
-- Additive & idempotent. Safe to run after 001 -> 002 -> 003 -> 004 -> 005.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. STUDENT FEE PLAN COLUMNS
-- Keeps `auto_deduct_fee` synced with `fee_payment_mode = 'auto'` for 005 compatibility.
-- -----------------------------------------------------------------------------
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS fee_payment_mode TEXT NOT NULL DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS auto_start_month TEXT,
  ADD COLUMN IF NOT EXISTS fee_pending_from_date DATE,
  ADD COLUMN IF NOT EXISTS fee_pending_till_date DATE,
  ADD COLUMN IF NOT EXISTS legacy_arrears_amount NUMERIC(10,2) NOT NULL DEFAULT 0;

ALTER TABLE public.students DROP CONSTRAINT IF EXISTS students_fee_payment_mode_check;
ALTER TABLE public.students
  ADD CONSTRAINT students_fee_payment_mode_check
  CHECK (fee_payment_mode IN ('monthly', 'auto'));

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
  ADD CONSTRAINT students_legacy_arrears_check
  CHECK (legacy_arrears_amount >= 0);

-- Keep legacy `auto_deduct_fee` boolean in sync with `fee_payment_mode`
CREATE OR REPLACE FUNCTION public.sync_student_fee_payment_mode()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.auto_deduct_fee := (NEW.fee_payment_mode = 'auto');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_students_sync_fee_mode ON public.students;
CREATE TRIGGER trg_students_sync_fee_mode
  BEFORE INSERT OR UPDATE OF fee_payment_mode ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.sync_student_fee_payment_mode();

-- -----------------------------------------------------------------------------
-- 2. FEE PAYMENTS COVERED PERIOD COLUMNS (audit trail for manual & auto rows)
-- -----------------------------------------------------------------------------
ALTER TABLE public.fee_payments
  ADD COLUMN IF NOT EXISTS covered_from_date DATE,
  ADD COLUMN IF NOT EXISTS covered_till_date DATE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_single_auto_deduct_per_student_month
  ON public.fee_payments (maktab_id, student_id, fee_month)
  WHERE entry_source = 'auto_deduct' AND fee_month IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. IDEMPOTENT INCOMING-MONTH AUTO-COLLECTION RPC (Asia/Kolkata)
-- Posts standing monthly fees for active `fee_payment_mode = 'auto'` students
-- from `auto_start_month` up through `p_up_to_month` (max = current IST month).
-- NEVER posts future months and NEVER creates duplicates for the same YYYY-MM.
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
      AND s.fee_payment_mode = 'auto'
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

    -- Ensure fee_account exists once per student+session
    SELECT id INTO v_account_id
    FROM public.fee_accounts
    WHERE maktab_id = p_maktab_id
      AND session_id = v_st.session_id
      AND student_id = v_st.id
    LIMIT 1;

    IF v_account_id IS NULL THEN
      INSERT INTO public.fee_accounts (maktab_id, session_id, student_id, total_applicable_fee)
      VALUES (p_maktab_id, v_st.session_id, v_st.id, v_fee_amount)
      RETURNING id INTO v_account_id;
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

-- -----------------------------------------------------------------------------
-- 4. UPDATE v_student_fee_balances & v_class_merit_rankings (security_invoker = true)
-- Auto-mode students show 0 current-month due (preserving explicit legacy_arrears_amount).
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
JOIN public.academic_sessions sess ON sess.id = s.session_id AND sess.maktab_id = s.maktab_id
LEFT JOIN public.fee_accounts fa
  ON fa.maktab_id = s.maktab_id AND fa.session_id = s.session_id AND fa.student_id = s.id
LEFT JOIN (
  SELECT
    fee_account_id,
    SUM(amount) FILTER (WHERE entry_source = 'manual') AS paid_manual,
    SUM(amount) FILTER (WHERE entry_source = 'auto_deduct') AS paid_auto,
    SUM(amount) AS total_paid
  FROM public.fee_payments
  GROUP BY fee_account_id
) pay ON pay.fee_account_id = fa.id
LEFT JOIN (
  SELECT fee_account_id, SUM(amount) AS total_waived
  FROM public.fee_waivers
  WHERE status = 'approved'
  GROUP BY fee_account_id
) w ON w.fee_account_id = fa.id;

REVOKE ALL ON TABLE public.v_student_fee_balances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_student_fee_balances TO authenticated;

-- Recreate v_class_merit_rankings (depends on v_student_fee_balances)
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
      RANK() OVER (
        PARTITION BY b.maktab_id, b.session_id, b.class_id, b.is_ranking_eligible
        ORDER BY b.grand_total DESC
      )
    ELSE NULL
  END::INTEGER AS official_rank
FROM base b;

REVOKE ALL ON TABLE public.v_class_merit_rankings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_class_merit_rankings TO authenticated;

-- Recreate v_student_exam_summary (depends on v_student_fee_balances)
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
    er.grand_total,
    ROUND((er.grand_total / 300.0) * 100, 2)::NUMERIC(6,2) AS percentage,
    er.quran_syllabus_covered,
    er.deeniyaat_syllabus_covered,
    er.remarks,
    COALESCE(fb.fee_status, 'DUE') AS fee_status,
    COALESCE(fb.outstanding_fee, 0)::NUMERIC(12,2) AS outstanding_fee,
    (COALESCE(fb.fee_status, 'DUE') IN ('CLEARED', 'WAIVED')) AS is_ranking_eligible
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

-- -----------------------------------------------------------------------------
-- OPTIONAL FUTURE SCHEDULE (COMMENTED OUT — DO NOT FORCE-ENABLE):
-- To run automatically on the 1st of each month at 06:00 IST (00:30 UTC):
--
-- SELECT cron.schedule(
--   'ihya-monthly-auto-collect',
--   '30 0 1 * *',
--   $$
--   SELECT public.run_incoming_auto_collections(m.id, NULL)
--   FROM public.maktabs m
--   WHERE m.status = 'active';
--   $$
-- );
-- -----------------------------------------------------------------------------
