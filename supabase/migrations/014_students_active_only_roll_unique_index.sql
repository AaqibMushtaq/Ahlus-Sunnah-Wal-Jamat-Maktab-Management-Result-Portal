-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 014: Active-Only Partial Unique Roll Number Index on public.students
-- Additive & idempotent. Safe to run after 001 -> ... -> 013.
-- =============================================================================
-- Root Cause Fixed:
--   Migration 001 created `CONSTRAINT uq_student_roll_class_session UNIQUE (session_id, class_id, roll_number)`
--   which blocked roll numbers (e.g. #1) even when the previous holder was
--   archived, inactive, transferred, or suspended.
-- Fix:
--   Drop the unconditional constraint/index on `roll_number` and replace it with
--   a partial unique index scoped to (maktab_id, session_id, class_id, roll_number)
--   strictly WHERE status = 'active'.
-- =============================================================================

-- 1. Drop known constraint name + any remaining UNIQUE constraint on public.students covering roll_number
ALTER TABLE public.students DROP CONSTRAINT IF EXISTS uq_student_roll_class_session;

DO $$
DECLARE
  v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'students'
      AND c.contype = 'u'
      AND pg_get_constraintdef(c.oid) ILIKE '%roll_number%'
  LOOP
    EXECUTE format('ALTER TABLE public.students DROP CONSTRAINT IF EXISTS %I', v_con);
  END LOOP;
END $$;

-- 2. Drop any standalone UNIQUE index on public.students covering roll_number
DO $$
DECLARE
  v_idx TEXT;
BEGIN
  FOR v_idx IN
    SELECT i.relname
    FROM pg_index ix
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'students'
      AND ix.indisunique = TRUE
      AND ix.indisprimary = FALSE
      AND pg_get_indexdef(i.oid) ILIKE '%roll_number%'
      AND i.relname <> 'idx_students_active_roll_unique'
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS public.%I', v_idx);
  END LOOP;
END $$;

-- 3. Enforce unique roll_number per (maktab_id, session_id, class_id) ONLY for active students
CREATE UNIQUE INDEX IF NOT EXISTS idx_students_active_roll_unique
  ON public.students (maktab_id, session_id, class_id, roll_number)
  WHERE status = 'active';
