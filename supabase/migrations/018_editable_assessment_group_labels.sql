-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 018: Editable Assessment Group Labels on Exam Field Templates
-- Additive & idempotent. Safe to run after 001 -> 017.
-- =============================================================================

ALTER TABLE public.exam_field_templates
  ADD COLUMN IF NOT EXISTS first_assessment_label TEXT NOT NULL DEFAULT 'First Assessment',
  ADD COLUMN IF NOT EXISTS first_assessment_total_label TEXT NOT NULL DEFAULT 'First Assessment Total',
  ADD COLUMN IF NOT EXISTS second_assessment_label TEXT NOT NULL DEFAULT 'Second Assessment';
