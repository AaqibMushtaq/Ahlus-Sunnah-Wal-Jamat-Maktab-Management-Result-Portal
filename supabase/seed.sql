-- =============================================================================
-- NOTE FOR MULTI-MAKTAB DEPLOYMENTS (Migration 004):
--   DO NOT run this legacy single-tenant seed.sql AFTER running
--   004_multi_maktab_ihya_ul_makatib.sql! Migration 004 sets `maktab_id NOT NULL`
--   on application_settings, classes, and academic_sessions, AND already seeds
--   the 3 active Khrew Maktabs cleanly. Skip seed.sql when running 001 -> 004.
-- =============================================================================
-- AHLUS SUNNAH WAL JAMAT — MAKTAB MANAGEMENT & RESULT PORTAL
-- Seed Data: Initial Institutional Configuration & Three Starter Classes
-- Run only once after migrations on a fresh database.
-- =============================================================================

-- Default application settings
INSERT INTO public.application_settings (
  organization_name,
  app_name,
  timezone,
  default_exam_max_marks,
  default_attendance_max_marks,
  default_passing_percentage,
  default_weekly_off_days,
  ranking_tie_strategy,
  ranking_basis
)
VALUES (
  'Ahlus Sunnah Wal Jamat',
  'Maktab Management & Result Portal',
  'Asia/Kolkata',
  200,
  100,
  33,
  ARRAY[0], -- Sunday weekly off (configurable in Settings)
  'competition',
  'grand_total'
)
ON CONFLICT DO NOTHING;

-- Initial three classes (as specified: Qaida, Nazra, Hifz / expandable by admin)
INSERT INTO public.classes (name, code, description, default_fee, display_order)
VALUES
  ('Class 1 - Qaida', 'CLS-1', 'Foundation Arabic alphabet, Makharij & Noorani Qaida', 1200, 1),
  ('Class 2 - Nazra', 'CLS-2', 'Fluent Quran recitation with Tajweed rules', 1500, 2),
  ('Class 3 - Hifz', 'CLS-3', 'Quran memorisation & revision with Tajweed', 1800, 3)
ON CONFLICT (code) DO NOTHING;

-- Initial active academic session
INSERT INTO public.academic_sessions (
  name,
  start_date,
  end_date,
  exam_start_date,
  exam_end_date,
  attendance_start_date,
  attendance_end_date,
  exam_max_marks,
  attendance_max_marks,
  passing_percentage,
  default_annual_fee,
  status,
  is_current,
  results_published
)
VALUES (
  '2026-2027 Term 1',
  '2026-09-01',
  '2026-12-31',
  '2026-12-15',
  '2026-12-28',
  '2026-09-01',
  '2026-12-31',
  200,
  100,
  33,
  1500,
  'active',
  TRUE,
  FALSE
)
ON CONFLICT (name) DO NOTHING;
