-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 015: Demotion-Only Transfer Type & Full Class Reassign Support
-- Additive & idempotent. Safe to run after 001 -> ... -> 014.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PERSIST transfer_type ('promoted' | 'demoted') ON student_class_history
-- Promotion never displays a 'Transferred' pill; Demotion displays 'Transferred'.
-- -----------------------------------------------------------------------------
ALTER TABLE public.student_class_history
  ADD COLUMN IF NOT EXISTS transfer_type TEXT NOT NULL DEFAULT 'promoted';

ALTER TABLE public.student_class_history DROP CONSTRAINT IF EXISTS student_class_history_transfer_type_check;
ALTER TABLE public.student_class_history
  ADD CONSTRAINT student_class_history_transfer_type_check
  CHECK (transfer_type IN ('promoted', 'demoted'));

GRANT UPDATE ON TABLE public.student_class_history TO authenticated;

DROP POLICY IF EXISTS "student_class_history_update_maktab" ON public.student_class_history;
CREATE POLICY "student_class_history_update_maktab"
  ON public.student_class_history FOR UPDATE TO authenticated
  USING (public.is_maktab_admin_for(maktab_id))
  WITH CHECK (public.is_maktab_admin_for(maktab_id));

-- -----------------------------------------------------------------------------
-- 2. ATOMIC CLASS REASSIGNMENT RPC BEFORE .from('classes').delete().select('id')
-- Reassigns active + archived students, exam_results, exams, examination_results,
-- subjects, examination_groups, class_syllabi, and student_class_history
-- safely inside one transaction before deleting the outgoing class row.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reassign_class_dependencies(
  p_maktab_id UUID,
  p_from_class_id UUID,
  p_to_class_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from_maktab UUID;
  v_to_maktab UUID;
  v_exam RECORD;
  v_target_exam_id UUID;
  v_students_moved INTEGER := 0;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: valid authenticated session required.';
  END IF;

  IF NOT public.is_maktab_admin_for(p_maktab_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin permission required for Maktab %.', p_maktab_id;
  END IF;

  IF p_from_class_id = p_to_class_id THEN
    RAISE EXCEPTION 'Target class must differ from outgoing class.';
  END IF;

  SELECT maktab_id INTO v_from_maktab FROM public.classes WHERE id = p_from_class_id;
  SELECT maktab_id INTO v_to_maktab FROM public.classes WHERE id = p_to_class_id;

  IF v_from_maktab IS NULL OR v_from_maktab <> p_maktab_id THEN
    RAISE EXCEPTION 'Outgoing class not found in Maktab %.', p_maktab_id;
  END IF;
  IF v_to_maktab IS NULL OR v_to_maktab <> p_maktab_id THEN
    RAISE EXCEPTION 'Target class not found in Maktab %.', p_maktab_id;
  END IF;

  -- Move BOTH active and archived/inactive/suspended/transferred students
  UPDATE public.students
  SET class_id = p_to_class_id, updated_at = NOW()
  WHERE maktab_id = p_maktab_id AND class_id = p_from_class_id;
  GET DIAGNOSTICS v_students_moved = ROW_COUNT;

  UPDATE public.subjects
  SET class_id = p_to_class_id, updated_at = NOW()
  WHERE maktab_id = p_maktab_id AND class_id = p_from_class_id;

  UPDATE public.examination_groups
  SET class_id = p_to_class_id, updated_at = NOW()
  WHERE maktab_id = p_maktab_id AND class_id = p_from_class_id;

  UPDATE public.examination_results
  SET class_id = p_to_class_id, calculated_at = NOW()
  WHERE maktab_id = p_maktab_id AND class_id = p_from_class_id
    AND NOT EXISTS (
      SELECT 1 FROM public.examination_results existing
      WHERE existing.maktab_id = p_maktab_id
        AND existing.session_id = public.examination_results.session_id
        AND existing.student_id = public.examination_results.student_id
        AND existing.class_id = p_to_class_id
    );
  DELETE FROM public.examination_results
  WHERE maktab_id = p_maktab_id AND class_id = p_from_class_id;

  -- Merge or move standardized exams & exam_results cleanly
  FOR v_exam IN
    SELECT * FROM public.exams
    WHERE maktab_id = p_maktab_id AND class_id = p_from_class_id
  LOOP
    SELECT id INTO v_target_exam_id
    FROM public.exams
    WHERE maktab_id = p_maktab_id
      AND session_id = v_exam.session_id
      AND class_id = p_to_class_id
      AND exam_type = v_exam.exam_type
      AND exam_month = v_exam.exam_month
    LIMIT 1;

    IF v_target_exam_id IS NULL THEN
      UPDATE public.exam_results
      SET class_id = p_to_class_id, updated_at = NOW()
      WHERE maktab_id = p_maktab_id AND exam_id = v_exam.id;

      UPDATE public.exams
      SET class_id = p_to_class_id, updated_at = NOW()
      WHERE id = v_exam.id;
    ELSE
      UPDATE public.exam_results
      SET exam_id = v_target_exam_id, class_id = p_to_class_id, updated_at = NOW()
      WHERE maktab_id = p_maktab_id
        AND exam_id = v_exam.id
        AND NOT EXISTS (
          SELECT 1 FROM public.exam_results er2
          WHERE er2.maktab_id = p_maktab_id
            AND er2.exam_id = v_target_exam_id
            AND er2.student_id = public.exam_results.student_id
        );

      DELETE FROM public.exam_results
      WHERE maktab_id = p_maktab_id AND exam_id = v_exam.id;

      DELETE FROM public.exams WHERE id = v_exam.id;
    END IF;
  END LOOP;

  -- Fallback for any standalone exam_results referencing outgoing class
  UPDATE public.exam_results
  SET class_id = p_to_class_id, updated_at = NOW()
  WHERE maktab_id = p_maktab_id AND class_id = p_from_class_id;

  -- Move non-conflicting class_syllabi rows; remove duplicates on outgoing class
  UPDATE public.class_syllabi
  SET class_id = p_to_class_id, updated_at = NOW()
  WHERE maktab_id = p_maktab_id
    AND class_id = p_from_class_id
    AND NOT EXISTS (
      SELECT 1 FROM public.class_syllabi cs2
      WHERE cs2.maktab_id = p_maktab_id
        AND cs2.class_id = p_to_class_id
        AND cs2.session_id = public.class_syllabi.session_id
        AND cs2.scope_type = public.class_syllabi.scope_type
        AND cs2.month_key = public.class_syllabi.month_key
    );
  DELETE FROM public.class_syllabi
  WHERE maktab_id = p_maktab_id AND class_id = p_from_class_id;

  -- Re-point FK links in student_class_history while keeping historical class names intact
  UPDATE public.student_class_history
  SET from_class_id = p_to_class_id
  WHERE maktab_id = p_maktab_id AND from_class_id = p_from_class_id;

  UPDATE public.student_class_history
  SET to_class_id = p_to_class_id
  WHERE maktab_id = p_maktab_id AND to_class_id = p_from_class_id;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'studentsMoved', v_students_moved,
    'fromClassId', p_from_class_id,
    'toClassId', p_to_class_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reassign_class_dependencies(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reassign_class_dependencies(UUID, UUID, UUID) TO authenticated;
