-- =============================================================================
-- AHLUS SUNNAH WAL JAMAT — MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 002: Row Level Security (RLS), Policies & Storage Security
-- =============================================================================

-- Enable RLS on every table in public schema
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.examination_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.examination_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_waivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- PROFILES POLICIES
-- -----------------------------------------------------------------------------
CREATE POLICY "profiles_select_self_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = (SELECT auth.uid()) OR public.is_admin());

CREATE POLICY "profiles_update_admin"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- APPLICATION SETTINGS POLICIES
-- -----------------------------------------------------------------------------
CREATE POLICY "settings_select_staff"
  ON public.application_settings FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

CREATE POLICY "settings_insert_admin"
  ON public.application_settings FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "settings_update_admin"
  ON public.application_settings FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- ACADEMIC SESSIONS, CLASSES, SUBJECTS, PERIODS, HOLIDAYS
-- -----------------------------------------------------------------------------
CREATE POLICY "sessions_select_staff" ON public.academic_sessions FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "sessions_insert_admin" ON public.academic_sessions FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "sessions_update_admin" ON public.academic_sessions FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "sessions_delete_admin" ON public.academic_sessions FOR DELETE TO authenticated USING (public.is_admin());

CREATE POLICY "classes_select_staff" ON public.classes FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "classes_insert_admin" ON public.classes FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "classes_update_admin" ON public.classes FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "classes_delete_admin" ON public.classes FOR DELETE TO authenticated USING (public.is_admin());

CREATE POLICY "periods_select_staff" ON public.attendance_periods FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "periods_insert_admin" ON public.attendance_periods FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "periods_update_admin" ON public.attendance_periods FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "periods_delete_admin" ON public.attendance_periods FOR DELETE TO authenticated USING (public.is_admin());

CREATE POLICY "holidays_select_staff" ON public.holidays FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "holidays_insert_admin" ON public.holidays FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "holidays_update_admin" ON public.holidays FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "holidays_delete_admin" ON public.holidays FOR DELETE TO authenticated USING (public.is_admin());

CREATE POLICY "exam_groups_select_staff" ON public.examination_groups FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "exam_groups_insert_admin" ON public.examination_groups FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "exam_groups_update_admin" ON public.examination_groups FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "exam_groups_delete_admin" ON public.examination_groups FOR DELETE TO authenticated USING (public.is_admin());

CREATE POLICY "subjects_select_staff" ON public.subjects FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "subjects_insert_admin" ON public.subjects FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "subjects_update_admin" ON public.subjects FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "subjects_delete_admin" ON public.subjects FOR DELETE TO authenticated USING (public.is_admin());

-- -----------------------------------------------------------------------------
-- STUDENTS & PHOTOS
-- -----------------------------------------------------------------------------
CREATE POLICY "students_select_staff" ON public.students FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "students_insert_admin" ON public.students FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "students_update_admin" ON public.students FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "students_delete_admin" ON public.students FOR DELETE TO authenticated USING (public.is_admin());

CREATE POLICY "student_photos_select_staff" ON public.student_photos FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "student_photos_insert_admin" ON public.student_photos FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "student_photos_update_admin" ON public.student_photos FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "student_photos_delete_admin" ON public.student_photos FOR DELETE TO authenticated USING (public.is_admin());

-- -----------------------------------------------------------------------------
-- ATTENDANCE RECORDS, MARKS & RESULTS
-- -----------------------------------------------------------------------------
CREATE POLICY "attendance_select_staff" ON public.attendance_records FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "attendance_insert_staff" ON public.attendance_records FOR INSERT TO authenticated WITH CHECK (public.is_active_staff());
CREATE POLICY "attendance_update_staff" ON public.attendance_records FOR UPDATE TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());

CREATE POLICY "marks_select_staff" ON public.student_marks FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "marks_insert_staff" ON public.student_marks FOR INSERT TO authenticated WITH CHECK (public.is_active_staff());
CREATE POLICY "marks_update_staff" ON public.student_marks FOR UPDATE TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());

CREATE POLICY "results_select_staff" ON public.examination_results FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "results_insert_admin" ON public.examination_results FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "results_update_admin" ON public.examination_results FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- FINANCIAL TABLES (No silent deletion of payments!)
-- -----------------------------------------------------------------------------
CREATE POLICY "fee_accounts_select_staff" ON public.fee_accounts FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "fee_accounts_insert_admin" ON public.fee_accounts FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "fee_accounts_update_admin" ON public.fee_accounts FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "fee_payments_select_staff" ON public.fee_payments FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "fee_payments_insert_admin" ON public.fee_payments FOR INSERT TO authenticated WITH CHECK (public.is_admin());
-- Notice: No UPDATE or DELETE policies on fee_payments to preserve immutable audit history.

CREATE POLICY "fee_waivers_select_staff" ON public.fee_waivers FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY "fee_waivers_insert_admin" ON public.fee_waivers FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "fee_waivers_update_admin" ON public.fee_waivers FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- AUDIT LOGS (Append-only for authenticated staff, readable by admins)
-- -----------------------------------------------------------------------------
CREATE POLICY "audit_logs_select_admin" ON public.audit_logs FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY "audit_logs_insert_staff" ON public.audit_logs FOR INSERT TO authenticated WITH CHECK (public.is_active_staff());

-- -----------------------------------------------------------------------------
-- SUPABASE STORAGE BUCKET: student-photos (PRIVATE)
-- Upsert requires INSERT + SELECT + UPDATE policies
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'student-photos',
  'student-photos',
  FALSE,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "student_photos_storage_select"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'student-photos' AND public.is_active_staff());

CREATE POLICY "student_photos_storage_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'student-photos' AND public.is_admin());

CREATE POLICY "student_photos_storage_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'student-photos' AND public.is_admin())
  WITH CHECK (bucket_id = 'student-photos' AND public.is_admin());

CREATE POLICY "student_photos_storage_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'student-photos' AND public.is_admin());
