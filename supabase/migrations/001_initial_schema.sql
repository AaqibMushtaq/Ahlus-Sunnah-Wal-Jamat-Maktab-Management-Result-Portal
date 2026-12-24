-- =============================================================================
-- AHLUS SUNNAH WAL JAMAT — MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 001: Core Schema, Constraints, Indexes & Triggers
-- =============================================================================

-- Enable pgcrypto for gen_random_uuid() (available by default in Supabase)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper trigger function for updated_at timestamps
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. PROFILES (Linked to auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'teacher' CHECK (role IN ('super_admin', 'admin', 'teacher', 'accountant')),
  phone TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Helper function to check if current user is an active admin
-- Uses profiles table (never user_metadata from JWT)
CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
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
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_active = TRUE
      AND role IN ('super_admin', 'admin')
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. APPLICATION SETTINGS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.application_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_name TEXT NOT NULL DEFAULT 'Ahlus Sunnah Wal Jamat',
  app_name TEXT NOT NULL DEFAULT 'Maktab Management & Result Portal',
  logo_url TEXT,
  address TEXT,
  contact_phone TEXT,
  contact_email TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  default_exam_max_marks NUMERIC(8,2) NOT NULL DEFAULT 200 CHECK (default_exam_max_marks > 0),
  default_attendance_max_marks NUMERIC(8,2) NOT NULL DEFAULT 100 CHECK (default_attendance_max_marks >= 0),
  default_passing_percentage NUMERIC(5,2) NOT NULL DEFAULT 33 CHECK (default_passing_percentage >= 0 AND default_passing_percentage <= 100),
  default_weekly_off_days INTEGER[] NOT NULL DEFAULT ARRAY[0], -- 0=Sunday, 5=Friday, etc.
  ranking_tie_strategy TEXT NOT NULL DEFAULT 'competition' CHECK (ranking_tie_strategy IN ('competition', 'dense', 'ordinal')),
  ranking_basis TEXT NOT NULL DEFAULT 'grand_total' CHECK (ranking_basis IN ('grand_total', 'exam_total', 'percentage')),
  grade_boundaries JSONB NOT NULL DEFAULT '[
    {"grade":"A+","minPercentage":90,"remarks":"Outstanding"},
    {"grade":"A","minPercentage":80,"remarks":"Excellent"},
    {"grade":"B+","minPercentage":70,"remarks":"Very Good"},
    {"grade":"B","minPercentage":60,"remarks":"Good"},
    {"grade":"C","minPercentage":50,"remarks":"Satisfactory"},
    {"grade":"D","minPercentage":33,"remarks":"Pass"},
    {"grade":"F","minPercentage":0,"remarks":"Needs Improvement"}
  ]'::jsonb,
  last_backup_at TIMESTAMPTZ,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_application_settings_updated_at
  BEFORE UPDATE ON public.application_settings
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 3. ACADEMIC SESSIONS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.academic_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  exam_start_date DATE,
  exam_end_date DATE,
  attendance_start_date DATE,
  attendance_end_date DATE,
  exam_max_marks NUMERIC(8,2) NOT NULL DEFAULT 200 CHECK (exam_max_marks > 0),
  attendance_max_marks NUMERIC(8,2) NOT NULL DEFAULT 100 CHECK (attendance_max_marks >= 0),
  passing_percentage NUMERIC(5,2) NOT NULL DEFAULT 33 CHECK (passing_percentage >= 0 AND passing_percentage <= 100),
  default_annual_fee NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (default_annual_fee >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'upcoming', 'archived')),
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  results_published BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_session_dates CHECK (end_date >= start_date)
);

-- Ensure at most one current session
CREATE UNIQUE INDEX IF NOT EXISTS idx_single_current_session
  ON public.academic_sessions (is_current)
  WHERE is_current = TRUE;

CREATE TRIGGER trg_academic_sessions_updated_at
  BEFORE UPDATE ON public.academic_sessions
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 4. CLASSES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  description TEXT,
  default_fee NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (default_fee >= 0),
  display_order INTEGER NOT NULL DEFAULT 0,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_class_code UNIQUE (code)
);

CREATE TRIGGER trg_classes_updated_at
  BEFORE UPDATE ON public.classes
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 5. STUDENTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_code TEXT NOT NULL UNIQUE, -- Auto-generated e.g. ASWJ-2026-0001
  roll_number TEXT NOT NULL,
  full_name TEXT NOT NULL,
  father_name TEXT NOT NULL,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  admission_date DATE NOT NULL DEFAULT CURRENT_DATE,
  quran_progress TEXT NOT NULL DEFAULT '',
  contact_phone TEXT,
  guardian_address TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived', 'transferred')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_student_roll_class_session UNIQUE (session_id, class_id, roll_number)
);

CREATE INDEX IF NOT EXISTS idx_students_class_session ON public.students(session_id, class_id);
CREATE INDEX IF NOT EXISTS idx_students_status ON public.students(status);
CREATE INDEX IF NOT EXISTS idx_students_name ON public.students(full_name);

CREATE TRIGGER trg_students_updated_at
  BEFORE UPDATE ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 6. STUDENT PHOTOS (Metadata pointing to private Supabase Storage bucket)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_single_current_student_photo
  ON public.student_photos (student_id)
  WHERE is_current = TRUE;

-- -----------------------------------------------------------------------------
-- 7. ATTENDANCE PERIODS (Default 4 months, fully editable per session)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  label TEXT NOT NULL, -- e.g. "Month 1 - September 2026"
  year INTEGER NOT NULL CHECK (year >= 2000 AND year <= 2100),
  month INTEGER NOT NULL CHECK (month >= 1 AND month <= 12), -- 1..12
  calendar_days INTEGER NOT NULL CHECK (calendar_days >= 28 AND calendar_days <= 31),
  weekly_off_days INTEGER[] NOT NULL DEFAULT ARRAY[0], -- JS weekday numbers: 0=Sun..6=Sat
  weekly_off_count INTEGER NOT NULL DEFAULT 0 CHECK (weekly_off_count >= 0),
  holiday_count INTEGER NOT NULL DEFAULT 0 CHECK (holiday_count >= 0),
  calculated_working_days INTEGER NOT NULL CHECK (calculated_working_days >= 0),
  manual_working_days INTEGER CHECK (manual_working_days IS NULL OR (manual_working_days >= 0 AND manual_working_days <= 31)),
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_attendance_period_session_month UNIQUE (session_id, year, month)
);

CREATE INDEX IF NOT EXISTS idx_attendance_periods_session ON public.attendance_periods(session_id);

CREATE TRIGGER trg_attendance_periods_updated_at
  BEFORE UPDATE ON public.attendance_periods
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 8. HOLIDAYS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  attendance_period_id UUID REFERENCES public.attendance_periods(id) ON DELETE CASCADE,
  holiday_date DATE NOT NULL,
  name TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_holiday_session_date UNIQUE (session_id, holiday_date)
);

CREATE INDEX IF NOT EXISTS idx_holidays_period ON public.holidays(attendance_period_id);

-- -----------------------------------------------------------------------------
-- 9. ATTENDANCE RECORDS (Monthly total present days per student)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  attendance_period_id UUID NOT NULL REFERENCES public.attendance_periods(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  present_days NUMERIC(5,2), -- NULL means missing entry; 0 means confirmed zero
  remarks TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_attendance_student_period UNIQUE (attendance_period_id, student_id),
  CONSTRAINT chk_present_days_non_negative CHECK (present_days IS NULL OR present_days >= 0)
);

CREATE INDEX IF NOT EXISTS idx_attendance_records_session_student ON public.attendance_records(session_id, student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_records_period ON public.attendance_records(attendance_period_id);

CREATE TRIGGER trg_attendance_records_updated_at
  BEFORE UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 10. EXAMINATION GROUPS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.examination_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  class_id UUID REFERENCES public.classes(id) ON DELETE RESTRICT, -- NULL = applies to all classes in session
  name TEXT NOT NULL,
  description TEXT,
  configured_max_marks NUMERIC(8,2) NOT NULL DEFAULT 100 CHECK (configured_max_marks > 0),
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exam_groups_session ON public.examination_groups(session_id);

CREATE TRIGGER trg_exam_groups_updated_at
  BEFORE UPDATE ON public.examination_groups
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 11. SUBJECTS (Manually managed, never hardcoded)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subjects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  class_id UUID REFERENCES public.classes(id) ON DELETE RESTRICT, -- NULL = applies to all classes
  group_id UUID REFERENCES public.examination_groups(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  code TEXT,
  max_marks NUMERIC(8,2) NOT NULL CHECK (max_marks > 0),
  pass_marks NUMERIC(8,2) CHECK (pass_marks IS NULL OR (pass_marks >= 0 AND pass_marks <= max_marks)),
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subjects_session_class ON public.subjects(session_id, class_id);
CREATE INDEX IF NOT EXISTS idx_subjects_group ON public.subjects(group_id);

CREATE TRIGGER trg_subjects_updated_at
  BEFORE UPDATE ON public.subjects
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 12. STUDENT MARKS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_marks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  obtained_marks NUMERIC(8,2), -- NULL means missing/not entered yet
  is_absent BOOLEAN NOT NULL DEFAULT FALSE,
  remarks TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_student_subject_session UNIQUE (session_id, student_id, subject_id),
  CONSTRAINT chk_obtained_marks_non_negative CHECK (obtained_marks IS NULL OR obtained_marks >= 0)
);

CREATE INDEX IF NOT EXISTS idx_student_marks_session_student ON public.student_marks(session_id, student_id);
CREATE INDEX IF NOT EXISTS idx_student_marks_subject ON public.student_marks(subject_id);

CREATE TRIGGER trg_student_marks_updated_at
  BEFORE UPDATE ON public.student_marks
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 13. EXAMINATION RESULTS (Materialized snapshot recalculated centrally)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.examination_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  total_working_days NUMERIC(8,2) NOT NULL DEFAULT 0,
  total_present_days NUMERIC(8,2) NOT NULL DEFAULT 0,
  total_absent_days NUMERIC(8,2) NOT NULL DEFAULT 0,
  attendance_marks NUMERIC(8,2) NOT NULL DEFAULT 0,
  attendance_max_marks NUMERIC(8,2) NOT NULL DEFAULT 100,
  exam_obtained NUMERIC(8,2) NOT NULL DEFAULT 0,
  exam_max_marks NUMERIC(8,2) NOT NULL DEFAULT 200,
  exam_percentage NUMERIC(6,2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(8,2) NOT NULL DEFAULT 0,
  grand_max_marks NUMERIC(8,2) NOT NULL DEFAULT 300,
  percentage NUMERIC(6,2) NOT NULL DEFAULT 0,
  grade TEXT NOT NULL DEFAULT 'F',
  is_complete BOOLEAN NOT NULL DEFAULT FALSE,
  is_pass BOOLEAN NOT NULL DEFAULT FALSE,
  fee_status TEXT NOT NULL DEFAULT 'DUE' CHECK (fee_status IN ('CLEARED', 'PARTIALLY_PAID', 'DUE', 'WAIVED')),
  outstanding_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  is_ranking_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  ineligibility_reason TEXT,
  official_rank INTEGER,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_result_session_student UNIQUE (session_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_results_session_class ON public.examination_results(session_id, class_id);
CREATE INDEX IF NOT EXISTS idx_results_rank ON public.examination_results(session_id, class_id, official_rank);

-- -----------------------------------------------------------------------------
-- 14. FEE ACCOUNTS (One per student per academic session)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  total_applicable_fee NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_applicable_fee >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_fee_account_session_student UNIQUE (session_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_fee_accounts_session ON public.fee_accounts(session_id);

CREATE TRIGGER trg_fee_accounts_updated_at
  BEFORE UPDATE ON public.fee_accounts
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 15. FEE PAYMENTS (Append-only ledger; corrections use reversal/adjustment)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fee_account_id UUID NOT NULL REFERENCES public.fee_accounts(id) ON DELETE RESTRICT,
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  receipt_number TEXT NOT NULL UNIQUE,
  amount NUMERIC(12,2) NOT NULL, -- Positive for payment, negative only for approved correction/reversal
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'bank_transfer', 'upi', 'cheque', 'other')),
  entry_type TEXT NOT NULL DEFAULT 'payment' CHECK (entry_type IN ('payment', 'correction', 'reversal')),
  corrects_payment_id UUID REFERENCES public.fee_payments(id) ON DELETE RESTRICT,
  notes TEXT,
  recorded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fee_payments_account ON public.fee_payments(fee_account_id);
CREATE INDEX IF NOT EXISTS idx_fee_payments_session_date ON public.fee_payments(session_id, payment_date);

-- -----------------------------------------------------------------------------
-- 16. FEE WAIVERS (Approved institutional waivers)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fee_waivers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fee_account_id UUID NOT NULL REFERENCES public.fee_accounts(id) ON DELETE RESTRICT,
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  approved_date DATE NOT NULL DEFAULT CURRENT_DATE,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'revoked')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fee_waivers_account ON public.fee_waivers(fee_account_id);

CREATE TRIGGER trg_fee_waivers_updated_at
  BEFORE UPDATE ON public.fee_waivers
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 17. AUDIT LOGS (Immutable operational & financial history)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);
