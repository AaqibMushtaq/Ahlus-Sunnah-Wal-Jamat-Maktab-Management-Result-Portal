-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 005: Standardized 300-Mark Exams, Class Syllabus,
--                Auto-Deduct Monthly Fees & Monthly Expenses
-- Additive & idempotent. Safe to run after 001 -> 002 -> 003 -> 004.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. EXPLICIT VIEW LOCKDOWN ON EXISTING 004 VIEWS
-- -----------------------------------------------------------------------------
ALTER VIEW IF EXISTS public.v_maktab_overview_stats SET (security_invoker = true);
REVOKE ALL ON TABLE public.v_maktab_overview_stats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_maktab_overview_stats TO authenticated;

ALTER VIEW IF EXISTS public.v_student_fee_balances SET (security_invoker = true);
REVOKE ALL ON TABLE public.v_student_fee_balances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_student_fee_balances TO authenticated;

ALTER VIEW IF EXISTS public.v_class_merit_rankings SET (security_invoker = true);
REVOKE ALL ON TABLE public.v_class_merit_rankings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_class_merit_rankings TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. CLASS SYLLABUS (Monthly & Yearly Targets)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.class_syllabi (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  maktab_id UUID NOT NULL REFERENCES public.maktabs(id) ON DELETE RESTRICT,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('monthly', 'yearly')),
  month_key TEXT NOT NULL, -- 'YEARLY' or 'YYYY-MM'
  quran_qaida_syllabus TEXT NOT NULL DEFAULT '',
  deeniyaat_syllabus TEXT NOT NULL DEFAULT '',
  notes TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_class_syllabus_scope UNIQUE (maktab_id, class_id, session_id, scope_type, month_key)
);

CREATE INDEX IF NOT EXISTS idx_class_syllabi_lookup ON public.class_syllabi (maktab_id, class_id, session_id);

DROP TRIGGER IF EXISTS trg_class_syllabi_updated_at ON public.class_syllabi;
CREATE TRIGGER trg_class_syllabi_updated_at
  BEFORE UPDATE ON public.class_syllabi
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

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
  SELECT maktab_id INTO v_sess_maktab FROM public.academic_sessions WHERE id = NEW.session_id;
  IF v_class_maktab IS NULL OR v_class_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on "%": class does not belong to maktab %.', TG_TABLE_NAME, NEW.maktab_id;
  END IF;
  IF v_sess_maktab IS NULL OR v_sess_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on "%": session does not belong to maktab %.', TG_TABLE_NAME, NEW.maktab_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_class_syllabi_same_maktab ON public.class_syllabi;
CREATE TRIGGER trg_class_syllabi_same_maktab
  BEFORE INSERT OR UPDATE OF maktab_id, class_id, session_id ON public.class_syllabi
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_maktab_class_session();

ALTER TABLE public.class_syllabi ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.class_syllabi FROM anon;

DROP POLICY IF EXISTS "class_syllabi_select_maktab" ON public.class_syllabi;
CREATE POLICY "class_syllabi_select_maktab" ON public.class_syllabi
  FOR SELECT TO authenticated USING (public.can_access_maktab(maktab_id));

DROP POLICY IF EXISTS "class_syllabi_insert_maktab" ON public.class_syllabi;
CREATE POLICY "class_syllabi_insert_maktab" ON public.class_syllabi
  FOR INSERT TO authenticated WITH CHECK (public.is_maktab_admin_for(maktab_id));

DROP POLICY IF EXISTS "class_syllabi_update_maktab" ON public.class_syllabi;
CREATE POLICY "class_syllabi_update_maktab" ON public.class_syllabi
  FOR UPDATE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id))
  WITH CHECK (public.is_maktab_admin_for(maktab_id));

-- -----------------------------------------------------------------------------
-- 3. STANDARDIZED EXAMS & 300-MARK EXAM RESULTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  maktab_id UUID NOT NULL REFERENCES public.maktabs(id) ON DELETE RESTRICT,
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  exam_type TEXT NOT NULL CHECK (exam_type IN ('monthly', 'six_month', 'yearly')),
  title TEXT NOT NULL,
  exam_month TEXT NOT NULL, -- 'YYYY-MM', 'H1', 'H2', or 'ANNUAL'
  exam_date DATE,
  default_quran_syllabus TEXT NOT NULL DEFAULT '',
  default_deeniyaat_syllabus TEXT NOT NULL DEFAULT '',
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_exam_maktab_class_period UNIQUE (maktab_id, session_id, class_id, exam_type, exam_month)
);

CREATE INDEX IF NOT EXISTS idx_exams_maktab_class ON public.exams (maktab_id, session_id, class_id);

DROP TRIGGER IF EXISTS trg_exams_updated_at ON public.exams;
CREATE TRIGGER trg_exams_updated_at
  BEFORE UPDATE ON public.exams
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_exams_same_maktab ON public.exams;
CREATE TRIGGER trg_exams_same_maktab
  BEFORE INSERT OR UPDATE OF maktab_id, class_id, session_id ON public.exams
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_maktab_class_session();

ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.exams FROM anon;

DROP POLICY IF EXISTS "exams_select_maktab" ON public.exams;
CREATE POLICY "exams_select_maktab" ON public.exams
  FOR SELECT TO authenticated USING (public.can_access_maktab(maktab_id));

DROP POLICY IF EXISTS "exams_insert_maktab" ON public.exams;
CREATE POLICY "exams_insert_maktab" ON public.exams
  FOR INSERT TO authenticated WITH CHECK (public.is_maktab_admin_for(maktab_id));

DROP POLICY IF EXISTS "exams_update_maktab" ON public.exams;
CREATE POLICY "exams_update_maktab" ON public.exams
  FOR UPDATE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id))
  WITH CHECK (public.is_maktab_admin_for(maktab_id));

-- Standardized 300-mark student exam results:
-- Quran & Qaida (Adayegi 50 + Rawanee 30 + Lehja 20 = 100) + Deeniyaat (100) + Attendance (100) = 300
CREATE TABLE IF NOT EXISTS public.exam_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  maktab_id UUID NOT NULL REFERENCES public.maktabs(id) ON DELETE RESTRICT,
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE RESTRICT,
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  quran_adayegi NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (quran_adayegi >= 0 AND quran_adayegi <= 50),
  quran_rawanee NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (quran_rawanee >= 0 AND quran_rawanee <= 30),
  quran_lehja NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (quran_lehja >= 0 AND quran_lehja <= 20),
  quran_total NUMERIC(5,2) GENERATED ALWAYS AS (quran_adayegi + quran_rawanee + quran_lehja) STORED,
  deeniyaat_marks NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (deeniyaat_marks >= 0 AND deeniyaat_marks <= 100),
  attendance_marks NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (attendance_marks >= 0 AND attendance_marks <= 100),
  grand_total NUMERIC(6,2) GENERATED ALWAYS AS (quran_adayegi + quran_rawanee + quran_lehja + deeniyaat_marks + attendance_marks) STORED,
  quran_syllabus_covered TEXT NOT NULL DEFAULT '',
  deeniyaat_syllabus_covered TEXT NOT NULL DEFAULT '',
  remarks TEXT,
  entered_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_exam_result_student UNIQUE (maktab_id, exam_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_exam_results_lookup ON public.exam_results (maktab_id, exam_id, class_id);
CREATE INDEX IF NOT EXISTS idx_exam_results_student ON public.exam_results (maktab_id, student_id);

DROP TRIGGER IF EXISTS trg_exam_results_updated_at ON public.exam_results;
CREATE TRIGGER trg_exam_results_updated_at
  BEFORE UPDATE ON public.exam_results
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_same_maktab_exam_result()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exam_maktab UUID;
  v_student_maktab UUID;
BEGIN
  SELECT maktab_id INTO v_exam_maktab FROM public.exams WHERE id = NEW.exam_id;
  SELECT maktab_id INTO v_student_maktab FROM public.students WHERE id = NEW.student_id;
  IF v_exam_maktab IS NULL OR v_exam_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on exam_results: exam belongs to a different Maktab.';
  END IF;
  IF v_student_maktab IS NULL OR v_student_maktab <> NEW.maktab_id THEN
    RAISE EXCEPTION 'Cross-Maktab violation on exam_results: student belongs to a different Maktab.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_exam_results_same_maktab ON public.exam_results;
CREATE TRIGGER trg_exam_results_same_maktab
  BEFORE INSERT OR UPDATE OF maktab_id, exam_id, student_id ON public.exam_results
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_maktab_exam_result();

ALTER TABLE public.exam_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.exam_results FROM anon;

DROP POLICY IF EXISTS "exam_results_select_maktab" ON public.exam_results;
CREATE POLICY "exam_results_select_maktab" ON public.exam_results
  FOR SELECT TO authenticated USING (public.can_access_maktab(maktab_id));

DROP POLICY IF EXISTS "exam_results_insert_maktab" ON public.exam_results;
CREATE POLICY "exam_results_insert_maktab" ON public.exam_results
  FOR INSERT TO authenticated WITH CHECK (public.can_access_maktab(maktab_id));

DROP POLICY IF EXISTS "exam_results_update_maktab" ON public.exam_results;
CREATE POLICY "exam_results_update_maktab" ON public.exam_results
  FOR UPDATE TO authenticated
  USING (public.can_access_maktab(maktab_id))
  WITH CHECK (public.can_access_maktab(maktab_id));

-- View: v_student_exam_summary (security_invoker = true, strictly partitioned, NULL rank if ineligible)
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
-- 4. AUTO-DEDUCT MONTHLY FEES & IDEMPOTENT RUNNER
-- -----------------------------------------------------------------------------
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS auto_deduct_fee BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS monthly_fee_amount NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS auto_deduct_day INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS advance_fee_balance NUMERIC(10,2) NOT NULL DEFAULT 0;

ALTER TABLE public.students DROP CONSTRAINT IF EXISTS students_auto_deduct_day_check;
ALTER TABLE public.students
  ADD CONSTRAINT students_auto_deduct_day_check CHECK (auto_deduct_day BETWEEN 1 AND 28);

ALTER TABLE public.students DROP CONSTRAINT IF EXISTS students_advance_fee_balance_check;
ALTER TABLE public.students
  ADD CONSTRAINT students_advance_fee_balance_check CHECK (advance_fee_balance >= 0);

ALTER TABLE public.fee_payments
  ADD COLUMN IF NOT EXISTS fee_month TEXT,
  ADD COLUMN IF NOT EXISTS entry_source TEXT NOT NULL DEFAULT 'manual';

ALTER TABLE public.fee_payments DROP CONSTRAINT IF EXISTS fee_payments_entry_source_check;
ALTER TABLE public.fee_payments
  ADD CONSTRAINT fee_payments_entry_source_check
  CHECK (entry_source IN ('manual', 'auto_deduct', 'advance_topup', 'reversal'));

-- Prevent duplicate auto-deduct charges for the same student & month
CREATE UNIQUE INDEX IF NOT EXISTS idx_single_auto_deduct_per_student_month
  ON public.fee_payments (maktab_id, student_id, fee_month)
  WHERE entry_source = 'auto_deduct' AND fee_month IS NOT NULL;

CREATE OR REPLACE FUNCTION public.run_monthly_auto_deduct(
  p_maktab_id UUID,
  p_month_key TEXT -- 'YYYY-MM'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_st RECORD;
  v_fee_due NUMERIC(10,2);
  v_account_id UUID;
  v_processed INTEGER := 0;
  v_skipped INTEGER := 0;
  v_insufficient INTEGER := 0;
  v_receipt TEXT;
BEGIN
  IF NOT public.is_maktab_admin_for(p_maktab_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required for maktab %.', p_maktab_id;
  END IF;

  IF p_month_key !~ '^\d{4}-\d{2}$' THEN
    RAISE EXCEPTION 'Invalid month_key "%". Expected YYYY-MM.', p_month_key;
  END IF;

  FOR v_st IN
    SELECT
      s.id,
      s.session_id,
      s.class_id,
      s.student_code,
      s.advance_fee_balance,
      COALESCE(s.monthly_fee_amount, c.default_fee, 0)::NUMERIC(10,2) AS fee_due
    FROM public.students s
    JOIN public.classes c ON c.id = s.class_id
    WHERE s.maktab_id = p_maktab_id
      AND s.status = 'active'
      AND s.auto_deduct_fee = TRUE
  LOOP
    -- Skip if already auto-deducted for this month
    IF EXISTS (
      SELECT 1 FROM public.fee_payments
      WHERE maktab_id = p_maktab_id
        AND student_id = v_st.id
        AND fee_month = p_month_key
        AND entry_source = 'auto_deduct'
    ) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    v_fee_due := v_st.fee_due;
    IF v_fee_due <= 0 THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    IF v_st.advance_fee_balance < v_fee_due THEN
      v_insufficient := v_insufficient + 1;
      CONTINUE;
    END IF;

    -- Ensure fee_account exists
    SELECT id INTO v_account_id
    FROM public.fee_accounts
    WHERE maktab_id = p_maktab_id
      AND session_id = v_st.session_id
      AND student_id = v_st.id
    LIMIT 1;

    IF v_account_id IS NULL THEN
      INSERT INTO public.fee_accounts (maktab_id, session_id, student_id, total_applicable_fee)
      VALUES (p_maktab_id, v_st.session_id, v_st.id, v_fee_due)
      RETURNING id INTO v_account_id;
    END IF;

    -- Deduct advance balance atomically
    UPDATE public.students
    SET advance_fee_balance = advance_fee_balance - v_fee_due,
        updated_at = NOW()
    WHERE id = v_st.id;

    v_receipt := 'AUTO-' || replace(p_month_key, '-', '') || '-' || v_st.student_code;

    INSERT INTO public.fee_payments (
      maktab_id, fee_account_id, session_id, student_id,
      receipt_number, amount, payment_date, payment_method,
      entry_type, entry_source, fee_month, notes, recorded_by
    )
    VALUES (
      p_maktab_id, v_account_id, v_st.session_id, v_st.id,
      v_receipt, v_fee_due, CURRENT_DATE, 'other',
      'payment', 'auto_deduct', p_month_key,
      'Monthly auto-deduction from advance balance for ' || p_month_key,
      (SELECT auth.uid())
    );

    v_processed := v_processed + 1;
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, maktab_id, action, entity_type, entity_id, details)
  VALUES (
    (SELECT auth.uid()),
    p_maktab_id,
    'RUN_MONTHLY_AUTO_DEDUCT',
    'fee_payments',
    p_month_key,
    jsonb_build_object(
      'processed', v_processed,
      'skipped', v_skipped,
      'insufficient_advance', v_insufficient
    )
  );

  RETURN jsonb_build_object(
    'month_key', p_month_key,
    'processed', v_processed,
    'skipped', v_skipped,
    'insufficient_advance', v_insufficient
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_monthly_auto_deduct(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.run_monthly_auto_deduct(UUID, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. MONTHLY EXPENSES TABLE & INCOME/EXPENSE SUMMARY VIEW
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  maktab_id UUID NOT NULL REFERENCES public.maktabs(id) ON DELETE RESTRICT,
  session_id UUID REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  month_key TEXT NOT NULL, -- 'YYYY-MM'
  category TEXT NOT NULL CHECK (category IN ('salary', 'electricity', 'maintenance', 'books_stationery', 'exam_printing', 'utilities', 'other')),
  title TEXT NOT NULL,
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  paid_to TEXT,
  reference_no TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
  void_reason TEXT,
  recorded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_maktab_month ON public.expenses (maktab_id, month_key);

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON public.expenses;
CREATE TRIGGER trg_expenses_updated_at
  BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Prevent silent hard DELETE of expenses (must void instead)
CREATE OR REPLACE FUNCTION public.prevent_expense_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Expenses cannot be deleted. Update status to "voided" with a void_reason instead.';
END;
$$;

DROP TRIGGER IF EXISTS trg_expenses_no_delete ON public.expenses;
CREATE TRIGGER trg_expenses_no_delete
  BEFORE DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.prevent_expense_delete();

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.expenses FROM anon;

DROP POLICY IF EXISTS "expenses_select_maktab" ON public.expenses;
CREATE POLICY "expenses_select_maktab" ON public.expenses
  FOR SELECT TO authenticated USING (public.can_access_maktab(maktab_id));

DROP POLICY IF EXISTS "expenses_insert_maktab" ON public.expenses;
CREATE POLICY "expenses_insert_maktab" ON public.expenses
  FOR INSERT TO authenticated WITH CHECK (public.is_maktab_admin_for(maktab_id));

DROP POLICY IF EXISTS "expenses_update_maktab" ON public.expenses;
CREATE POLICY "expenses_update_maktab" ON public.expenses
  FOR UPDATE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id))
  WITH CHECK (public.is_maktab_admin_for(maktab_id));

-- Monthly Finance Summary View (active expenses only vs manual + auto-deduct fees)
DROP VIEW IF EXISTS public.v_monthly_finance_summary;
CREATE VIEW public.v_monthly_finance_summary
WITH (security_invoker = true)
AS
WITH fee_months AS (
  SELECT
    maktab_id,
    COALESCE(fee_month, to_char(payment_date, 'YYYY-MM')) AS month_key,
    COALESCE(SUM(CASE WHEN entry_source = 'manual' THEN amount ELSE 0 END), 0)::NUMERIC(12,2) AS fee_collected_manual,
    COALESCE(SUM(CASE WHEN entry_source = 'auto_deduct' THEN amount ELSE 0 END), 0)::NUMERIC(12,2) AS fee_collected_auto,
    COALESCE(SUM(amount), 0)::NUMERIC(12,2) AS fee_collected_total
  FROM public.fee_payments
  GROUP BY maktab_id, COALESCE(fee_month, to_char(payment_date, 'YYYY-MM'))
),
exp_months AS (
  SELECT
    maktab_id,
    month_key,
    COALESCE(SUM(amount) FILTER (WHERE status = 'active'), 0)::NUMERIC(12,2) AS expense_total
  FROM public.expenses
  GROUP BY maktab_id, month_key
)
SELECT
  COALESCE(f.maktab_id, e.maktab_id) AS maktab_id,
  COALESCE(f.month_key, e.month_key) AS month_key,
  COALESCE(f.fee_collected_manual, 0)::NUMERIC(12,2) AS fee_collected_manual,
  COALESCE(f.fee_collected_auto, 0)::NUMERIC(12,2) AS fee_collected_auto,
  COALESCE(f.fee_collected_total, 0)::NUMERIC(12,2) AS fee_collected_total,
  COALESCE(e.expense_total, 0)::NUMERIC(12,2) AS expense_total,
  (COALESCE(f.fee_collected_total, 0) - COALESCE(e.expense_total, 0))::NUMERIC(12,2) AS net_balance
FROM fee_months f
FULL OUTER JOIN exp_months e
  ON e.maktab_id = f.maktab_id AND e.month_key = f.month_key;

REVOKE ALL ON TABLE public.v_monthly_finance_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_monthly_finance_summary TO authenticated;
