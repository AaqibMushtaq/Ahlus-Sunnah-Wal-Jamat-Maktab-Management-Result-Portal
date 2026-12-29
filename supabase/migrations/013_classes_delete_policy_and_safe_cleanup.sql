-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 013: Restore Maktab-Scoped DELETE Policy on public.classes
-- Additive & idempotent. Safe to run after 001 -> ... -> 012.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. RESTORE Maktab-Scoped DELETE RLS POLICY ON public.classes
-- Migration 004 dropped 002's "classes_delete_admin" policy and recreated only
-- SELECT/INSERT/UPDATE, causing DELETE on public.classes to match 0 rows silently.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "classes_delete_maktab" ON public.classes;
CREATE POLICY "classes_delete_maktab"
  ON public.classes FOR DELETE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.classes TO authenticated;

-- Also allow Maktab-scoped DELETE on class_syllabi & exams for cleanup of empty classes
DROP POLICY IF EXISTS "class_syllabi_delete_maktab" ON public.class_syllabi;
CREATE POLICY "class_syllabi_delete_maktab"
  ON public.class_syllabi FOR DELETE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id));

DROP POLICY IF EXISTS "exams_delete_maktab" ON public.exams;
CREATE POLICY "exams_delete_maktab"
  ON public.exams FOR DELETE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id));

-- Allow deleting an otherwise empty class that only had class_syllabi notes attached
DO $$
DECLARE
  v_fk TEXT;
BEGIN
  SELECT tc.constraint_name INTO v_fk
  FROM information_schema.table_constraints tc
  JOIN information_schema.key_column_usage kcu
    ON tc.constraint_name = kcu.constraint_name
   AND tc.table_schema = kcu.table_schema
  WHERE tc.table_schema = 'public'
    AND tc.table_name = 'class_syllabi'
    AND tc.constraint_type = 'FOREIGN KEY'
    AND kcu.column_name = 'class_id'
  LIMIT 1;

  IF v_fk IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.class_syllabi DROP CONSTRAINT IF EXISTS %I', v_fk);
  END IF;
END $$;

ALTER TABLE public.class_syllabi
  ADD CONSTRAINT class_syllabi_class_id_fkey
  FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;
