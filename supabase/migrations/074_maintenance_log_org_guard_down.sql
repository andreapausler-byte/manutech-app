-- Rollback della 074: rimette le policy di scrittura della 020 e
-- create_maintenance_log della 028 (senza controlli sui riferimenti),
-- poi toglie maintenance_log_refs_ok. L'app non se ne accorge.

DROP POLICY IF EXISTS "mlogs_insert" ON public.maintenance_logs;
CREATE POLICY "mlogs_insert" ON public.maintenance_logs
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_my_org_id());

DROP POLICY IF EXISTS "mlogs_update" ON public.maintenance_logs;
CREATE POLICY "mlogs_update" ON public.maintenance_logs
  FOR UPDATE TO authenticated
  USING (org_id = public.get_my_org_id() AND public.get_my_role() IN ('admin', 'tecnico'));

CREATE OR REPLACE FUNCTION public.create_maintenance_log(
  _machine_id UUID,
  _title TEXT,
  _plan_id UUID DEFAULT NULL,
  _report_id UUID DEFAULT NULL,
  _component_id UUID DEFAULT NULL,
  _type TEXT DEFAULT 'programmata',
  _description TEXT DEFAULT NULL,
  _performed_by_name TEXT DEFAULT NULL,
  _duration_minutes INTEGER DEFAULT NULL,
  _parts_replaced TEXT DEFAULT NULL,
  _performed_at TIMESTAMPTZ DEFAULT now(),
  _is_external BOOLEAN DEFAULT FALSE,
  _contractor_name TEXT DEFAULT NULL,
  _contractor_reference TEXT DEFAULT NULL,
  _media JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _org_id TEXT;
  _role TEXT;
  _user_id UUID;
  _result JSONB;
BEGIN
  SELECT id, org_id, role INTO _user_id, _org_id, _role
    FROM public.users WHERE auth_id = auth.uid() LIMIT 1;

  IF _org_id IS NULL THEN
    RAISE EXCEPTION 'Profilo utente non trovato';
  END IF;
  IF _role NOT IN ('admin', 'tecnico') THEN
    RAISE EXCEPTION 'Permesso negato: ruolo % non autorizzato', _role;
  END IF;

  INSERT INTO public.maintenance_logs (
    machine_id, plan_id, report_id, component_id, type, title, description,
    performed_by, performed_by_name, duration_minutes, parts_replaced,
    performed_at, org_id,
    is_external, contractor_name, contractor_reference, media
  ) VALUES (
    _machine_id, _plan_id, _report_id, _component_id, _type, _title, _description,
    _user_id, _performed_by_name, _duration_minutes, _parts_replaced,
    _performed_at, _org_id,
    COALESCE(_is_external, FALSE), _contractor_name, _contractor_reference, COALESCE(_media, '[]'::jsonb)
  )
  RETURNING to_jsonb(maintenance_logs.*) INTO _result;

  RETURN _result;
END;
$$;

DROP FUNCTION IF EXISTS public.maintenance_log_refs_ok(UUID, UUID, UUID, UUID, BOOLEAN);
