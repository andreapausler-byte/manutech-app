-- Migration 074 — Interventi registrati: solo cose della propria organizzazione
--
-- Un intervento (maintenance_logs) nomina una macchina e, se serve, un
-- piano, un pezzo e una segnalazione. Fino alla 073 nessuno controllava
-- che fossero della stessa organizzazione:
--   - create_maintenance_log (028, SECURITY DEFINER) scrive l'org di chi
--     chiama, ma accetta qualunque macchina, piano, pezzo e segnalazione;
--   - la policy mlogs_insert (020) controlla solo l'org della riga, per
--     qualunque ruolo, e mlogs_update non controlla i riferimenti.
-- Con l'iscrizione aperta (signup-org) l'admin di un'altra org che
-- conoscesse l'id di un nostro piano potrebbe registrarci sopra un
-- intervento. Noi non vedremmo la riga, ma le scadenze (065, 072)
-- cercano l'ultimo intervento del piano senza guardare l'org: il piano
-- risulterebbe fatto e sparirebbe dagli scaduti.
--
-- Da qui:
--   1. maintenance_log_refs_ok() — macchina, piano, pezzo e segnalazione
--      sono della mia org e, se richiesto, della stessa macchina;
--   2. create_maintenance_log — stessa firma e stesso risultato della 028,
--      con un controllo e un messaggio per ciascun riferimento;
--   3. mlogs_insert — solo admin e tecnico (come la RPC), riferimenti
--      della mia org e della stessa macchina;
--   4. mlogs_update — riferimenti della mia org. Non si chiede la stessa
--      macchina: una segnalazione spostata dopo su un'altra macchina, o
--      una macchina rinominata, non deve impedire di aggiungere una nota
--      a un intervento vecchio.
--
-- Nessun dato toccato: le regole valgono per le scritture nuove. Il 9/12,
-- dei 126 interventi in produzione (tutti della stessa org, tutti
-- registrati da admin o tecnici) 124 erano coerenti; i 2 del 6/3/2026
-- puntano a segnalazioni vecchie, senza machine_id, di macchine poi
-- rinominate. Restano come sono e si possono ancora correggere (vedi 4).
-- L'app non cambia: registra solo da segnalazioni che la scheda macchina
-- mostra, con la stessa regola (machine_id, o il nome per le vecchie).
--
-- Rollback: 074_maintenance_log_org_guard_down.sql.


-- ─── 1. I riferimenti di un intervento sono della mia org ──────────
-- Usata dalle policy. Guarda solo la mia org (get_my_org_id), così
-- chiamata da sola non dice niente delle altre.
-- Segnalazioni vecchie senza machine_id: vale il nome della macchina,
-- come per la galleria (060).
CREATE OR REPLACE FUNCTION public.maintenance_log_refs_ok(
  _machine_id   UUID,
  _plan_id      UUID,
  _component_id UUID,
  _report_id    UUID,
  _same_machine BOOLEAN DEFAULT TRUE
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT public.get_my_org_id() AS org
  ),
  mach AS (
    SELECT m.id, m.name
      FROM public.machines m, me
     WHERE m.id = _machine_id AND m.org_id = me.org
  )
  SELECT EXISTS (SELECT 1 FROM mach)
    AND (_plan_id IS NULL OR EXISTS (
      SELECT 1 FROM public.maintenance_plans p, me
       WHERE p.id = _plan_id AND p.org_id = me.org
         AND (NOT _same_machine OR p.machine_id = _machine_id)
    ))
    AND (_component_id IS NULL OR EXISTS (
      SELECT 1 FROM public.machine_components c, me
       WHERE c.id = _component_id AND c.org_id = me.org
         AND (NOT _same_machine OR c.machine_id = _machine_id)
    ))
    AND (_report_id IS NULL OR EXISTS (
      SELECT 1 FROM public.reports r, me, mach
       WHERE r.id = _report_id AND r.org_id = me.org
         AND (NOT _same_machine
              OR r.machine_id = _machine_id
              OR (r.machine_id IS NULL AND r.machine = mach.name))
    ));
$$;

REVOKE ALL ON FUNCTION public.maintenance_log_refs_ok(UUID, UUID, UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.maintenance_log_refs_ok(UUID, UUID, UUID, UUID, BOOLEAN) TO authenticated;


-- ─── 2. create_maintenance_log con i controlli ─────────────────────
-- Copia della 028 (stessa firma, stesso risultato), più i controlli
-- tra «Permesso negato» e l'insert.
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
  v_machine_name TEXT;
BEGIN
  SELECT id, org_id, role INTO _user_id, _org_id, _role
    FROM public.users WHERE auth_id = auth.uid() LIMIT 1;

  IF _org_id IS NULL THEN
    RAISE EXCEPTION 'Profilo utente non trovato';
  END IF;
  IF _role NOT IN ('admin', 'tecnico') THEN
    RAISE EXCEPTION 'Permesso negato: ruolo % non autorizzato', _role;
  END IF;

  -- 074: la macchina dev'essere della mia org; piano, pezzo e
  -- segnalazione della mia org e di questa macchina.
  SELECT m.name INTO v_machine_name
    FROM public.machines m
   WHERE m.id = _machine_id AND m.org_id = _org_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Macchinario non trovato';
  END IF;

  IF _plan_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.maintenance_plans p
     WHERE p.id = _plan_id AND p.org_id = _org_id AND p.machine_id = _machine_id
  ) THEN
    RAISE EXCEPTION 'Piano non trovato su questo macchinario';
  END IF;

  IF _component_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.machine_components c
     WHERE c.id = _component_id AND c.org_id = _org_id AND c.machine_id = _machine_id
  ) THEN
    RAISE EXCEPTION 'Componente non trovato su questo macchinario';
  END IF;

  IF _report_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.reports r
     WHERE r.id = _report_id AND r.org_id = _org_id
       AND (r.machine_id = _machine_id OR (r.machine_id IS NULL AND r.machine = v_machine_name))
  ) THEN
    RAISE EXCEPTION 'Segnalazione non trovata su questo macchinario';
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


-- ─── 3. e 4. Le policy di scrittura ────────────────────────────────
-- L'app scrive con la RPC; l'insert diretto è il suo ripiego quando la
-- RPC non risponde (db.createMaintenanceLog), e ora segue le stesse
-- regole. Lettura ed eliminazione restano come nella 020.
DROP POLICY IF EXISTS "mlogs_insert" ON public.maintenance_logs;
CREATE POLICY "mlogs_insert" ON public.maintenance_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.get_my_org_id()
    AND public.get_my_role() IN ('admin', 'tecnico')
    AND public.maintenance_log_refs_ok(machine_id, plan_id, component_id, report_id, TRUE)
  );

DROP POLICY IF EXISTS "mlogs_update" ON public.maintenance_logs;
CREATE POLICY "mlogs_update" ON public.maintenance_logs
  FOR UPDATE TO authenticated
  USING (org_id = public.get_my_org_id() AND public.get_my_role() IN ('admin', 'tecnico'))
  WITH CHECK (
    org_id = public.get_my_org_id()
    AND public.maintenance_log_refs_ok(machine_id, plan_id, component_id, report_id, FALSE)
  );
