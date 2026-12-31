-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 016: Atomic Fee Plan Sync, Auto-Collect Account Alignment &
--                Multi-Maktab Academic Session CRUD Policies + Atomic RPCs
-- Additive & idempotent. Safe to run after 001 -> ... -> 015.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ACADEMIC SESSIONS MULTI-MAKTAB INTEGRITY & DELETE POLICY
-- Ensures per-Maktab case-insensitive session names, restores DELETE RLS policy,
-- and provides atomic per-Maktab save/activate RPCs that never hit 23505 collisions.
-- -----------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_session_name_lower_per_maktab
  ON public.academic_sessions (maktab_id, LOWER(TRIM(name)));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.academic_sessions TO authenticated;

DROP POLICY IF EXISTS "academic_sessions_delete_maktab" ON public.academic_sessions;
CREATE POLICY "academic_sessions_delete_maktab"
  ON public.academic_sessions FOR DELETE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id));

CREATE OR REPLACE FUNCTION public.set_active_academic_session(
  p_maktab_id UUID,
  p_session_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session_maktab UUID;
  v_session_name TEXT;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: valid authenticated session required.';
  END IF;

  IF p_maktab_id IS NULL OR NOT public.is_maktab_admin_for(p_maktab_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin permission required for Maktab %.', p_maktab_id;
  END IF;

  SELECT maktab_id, name INTO v_session_maktab, v_session_name
  FROM public.academic_sessions
  WHERE id = p_session_id;

  IF v_session_maktab IS NULL OR v_session_maktab <> p_maktab_id THEN
    RAISE EXCEPTION 'Academic session not found in Maktab %.', p_maktab_id;
  END IF;

  UPDATE public.academic_sessions
  SET is_current = FALSE, updated_at = NOW()
  WHERE maktab_id = p_maktab_id
    AND is_current = TRUE
    AND id <> p_session_id;

  UPDATE public.academic_sessions
  SET is_current = TRUE, status = 'active', updated_at = NOW()
  WHERE maktab_id = p_maktab_id
    AND id = p_session_id;

  INSERT INTO public.audit_logs (actor_id, maktab_id, action, entity_type, entity_id, details)
  VALUES (
    (SELECT auth.uid()),
    p_maktab_id,
    'SET_CURRENT_SESSION',
    'academic_session',
    p_session_id::TEXT,
    jsonb_build_object('name', v_session_name)
  );

  RETURN jsonb_build_object('ok', TRUE, 'sessionId', p_session_id, 'maktabId', p_maktab_id);
END;
$$;

REVOKE ALL ON FUNCTION public.set_active_academic_session(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_active_academic_session(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_academic_session(
  p_id UUID,
  p_maktab_id UUID,
  p_name TEXT,
  p_start_date DATE,
  p_end_date DATE,
  p_exam_max_marks NUMERIC DEFAULT 200,
  p_attendance_max_marks NUMERIC DEFAULT 100,
  p_passing_percentage NUMERIC DEFAULT 33,
  p_default_annual_fee NUMERIC DEFAULT 1500,
  p_status TEXT DEFAULT 'active',
  p_is_current BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_name TEXT;
  v_id UUID;
  v_existing_maktab UUID;
  v_status TEXT;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: valid authenticated session required.';
  END IF;

  IF p_maktab_id IS NULL OR NOT public.is_maktab_admin_for(p_maktab_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin permission required for Maktab %.', p_maktab_id;
  END IF;

  v_clean_name := NULLIF(TRIM(COALESCE(p_name, '')), '');
  IF v_clean_name IS NULL THEN
    RAISE EXCEPTION 'Session name is required.';
  END IF;

  IF p_end_date IS NULL OR p_start_date IS NULL OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'End date must be on or after start date.';
  END IF;

  v_id := COALESCE(p_id, gen_random_uuid());
  v_status := CASE WHEN p_status IN ('active', 'upcoming', 'archived') THEN p_status ELSE 'active' END;
  IF COALESCE(p_is_current, FALSE) THEN
    v_status := 'active';
  END IF;

  SELECT maktab_id INTO v_existing_maktab FROM public.academic_sessions WHERE id = v_id;
  IF v_existing_maktab IS NOT NULL AND v_existing_maktab <> p_maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab modification denied for academic session %.', v_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.academic_sessions
    WHERE maktab_id = p_maktab_id
      AND LOWER(TRIM(name)) = LOWER(v_clean_name)
      AND id <> v_id
  ) THEN
    RAISE EXCEPTION 'Academic session "%" already exists in this Maktab.', v_clean_name;
  END IF;

  IF COALESCE(p_is_current, FALSE) THEN
    UPDATE public.academic_sessions
    SET is_current = FALSE, updated_at = NOW()
    WHERE maktab_id = p_maktab_id
      AND is_current = TRUE
      AND id <> v_id;
  END IF;

  IF v_existing_maktab IS NULL THEN
    INSERT INTO public.academic_sessions (
      id, maktab_id, name, start_date, end_date,
      exam_max_marks, attendance_max_marks, passing_percentage, default_annual_fee,
      status, is_current, results_published
    )
    VALUES (
      v_id, p_maktab_id, v_clean_name, p_start_date, p_end_date,
      COALESCE(p_exam_max_marks, 200), COALESCE(p_attendance_max_marks, 100),
      COALESCE(p_passing_percentage, 33), COALESCE(p_default_annual_fee, 0),
      v_status, COALESCE(p_is_current, FALSE), FALSE
    );
  ELSE
    UPDATE public.academic_sessions
    SET
      name = v_clean_name,
      start_date = p_start_date,
      end_date = p_end_date,
      exam_max_marks = COALESCE(p_exam_max_marks, exam_max_marks),
      attendance_max_marks = COALESCE(p_attendance_max_marks, attendance_max_marks),
      passing_percentage = COALESCE(p_passing_percentage, passing_percentage),
      default_annual_fee = COALESCE(p_default_annual_fee, default_annual_fee),
      status = v_status,
      is_current = COALESCE(p_is_current, FALSE),
      updated_at = NOW()
    WHERE id = v_id AND maktab_id = p_maktab_id;
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'maktabId', p_maktab_id);
END;
$$;

REVOKE ALL ON FUNCTION public.save_academic_session(UUID, UUID, TEXT, DATE, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_academic_session(UUID, UUID, TEXT, DATE, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, BOOLEAN) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. ALIGN run_incoming_auto_collections WITH UPDATED fee_accounts.total_applicable_fee
--    & ADD ATOMIC save_student_fee_plan RPC (students + fee_accounts + auto post)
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

    -- Ensure fee_account exists once per student+session AND keep total_applicable_fee synced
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

  INSERT INTO public.fee_accounts (maktab_id, session_id, student_id, total_applicable_fee)
  VALUES (v_maktab_id, v_session_id, p_student_id, v_applicable)
  ON CONFLICT (session_id, student_id)
  DO UPDATE SET
    total_applicable_fee = EXCLUDED.total_applicable_fee,
    updated_at = NOW();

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
