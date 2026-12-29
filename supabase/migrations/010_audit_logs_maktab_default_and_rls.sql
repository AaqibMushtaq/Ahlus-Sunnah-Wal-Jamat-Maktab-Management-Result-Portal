-- =============================================================================
-- IHYA-UL-MAKATIB KHREW — MULTI-MAKTAB MANAGEMENT & RESULT PORTAL
-- Migration 010: Audit Logs Maktab Context Default & Tenant-Scoped Insert RLS
-- Additive and idempotent: safe to run after 001..009.
-- =============================================================================

-- Automatically scope non-super_admin audit log inserts to the caller's
-- active Maktab and actor_id BEFORE RLS WITH CHECK evaluation runs.
CREATE OR REPLACE FUNCTION public.fill_audit_log_context()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID;
  v_caller_maktab UUID;
BEGIN
  v_caller_id := (SELECT auth.uid());

  IF NEW.actor_id IS NULL AND v_caller_id IS NOT NULL THEN
    NEW.actor_id := v_caller_id;
  END IF;

  IF NEW.maktab_id IS NULL AND v_caller_id IS NOT NULL AND NOT public.is_super_admin() THEN
    v_caller_maktab := public.current_user_maktab_id();
    IF v_caller_maktab IS NOT NULL THEN
      NEW.maktab_id := v_caller_maktab;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_fill_context ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_fill_context
  BEFORE INSERT ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_audit_log_context();

-- Keep audit_logs readable only by super_admin or active maktab_admin of that Maktab,
-- and insertable by super_admin or active staff strictly within their own Maktab.
DROP POLICY IF EXISTS "audit_logs_select_maktab" ON public.audit_logs;
CREATE POLICY "audit_logs_select_maktab"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (maktab_id IS NOT NULL AND public.is_maktab_admin_for(maktab_id))
  );

DROP POLICY IF EXISTS "audit_logs_insert_maktab" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_maktab"
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      maktab_id IS NOT NULL
      AND maktab_id = public.current_user_maktab_id()
      AND public.can_access_maktab(maktab_id)
      AND (actor_id IS NULL OR actor_id = (SELECT auth.uid()))
    )
  );
