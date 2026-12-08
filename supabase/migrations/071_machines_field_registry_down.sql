-- Rollback della 071: l'anagrafica torna a scriverla solo l'ufficio.
--
-- Cosa si perde:
--   - i gruppi: i pezzi tornano tutti allo stesso livello (parent_id);
--   - chi ha creato cosa e cosa è stato rivisto (created_by, reviewed_at);
--   - i dati di targa (nameplate).
-- Se servono, prima salva il risultato di
--   SELECT id, name, parent_id, created_by_name, reviewed_at, nameplate FROM public.machine_components;
--   SELECT id, name, created_by_name, reviewed_at, nameplate FROM public.machines;
--
-- I file già caricati in «Schemi elettrici» restano negli allegati con
-- category = 'schema_elettrico': il client li mostra con l'etichetta
-- grezza finché non li sposti, per esempio con
--   UPDATE public.machines SET attachments = (
--     SELECT jsonb_agg(CASE WHEN a->>'category' = 'schema_elettrico'
--                           THEN jsonb_set(a, '{category}', '"scheda_tecnica"') ELSE a END)
--       FROM jsonb_array_elements(attachments) a)
--    WHERE attachments @> '[{"category":"schema_elettrico"}]';
--
-- NB: si torna ad `allow_all_machines` (USING true) perché è lo stato
-- di prima. Era un buco: non lasciarlo così più del necessario.


-- ─── 6. add_machine_attachment senza schema_elettrico (062) ───────
CREATE OR REPLACE FUNCTION public.add_machine_attachment(
  _machine_id UUID,
  _attachment JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org          TEXT;
  v_user_id      UUID;
  v_user_name    TEXT;
  v_url          TEXT;
  v_type         TEXT;
  v_category     TEXT;
  v_name         TEXT;
  v_component_id UUID;
  v_component    TEXT;
  v_attachments  JSONB;
  v_new          JSONB;
BEGIN
  SELECT u.id, u.org_id, u.name INTO v_user_id, v_org, v_user_name
    FROM public.users u WHERE u.auth_id = auth.uid() LIMIT 1;
  IF v_org IS NULL THEN RAISE EXCEPTION 'Profilo non trovato'; END IF;

  v_url := NULLIF(_attachment->>'url', '');
  IF v_url IS NULL THEN RAISE EXCEPTION 'URL allegato mancante'; END IF;

  v_type := COALESCE(_attachment->>'type', 'pdf');
  IF v_type NOT IN ('image', 'video', 'pdf') THEN
    RAISE EXCEPTION 'Tipo allegato non ammesso: %', v_type;
  END IF;

  v_category := COALESCE(NULLIF(_attachment->>'category', ''), 'foto');
  IF v_category NOT IN (
    'foto', 'scheda_tecnica', 'manuale_uso', 'manuale_manutenzione',
    'intervento_esterno', 'contratto_manutenzione', 'certificato'
  ) THEN
    RAISE EXCEPTION 'Categoria non ammessa: %', v_category;
  END IF;

  SELECT COALESCE(m.attachments, '[]'::jsonb) INTO v_attachments
    FROM public.machines m
   WHERE m.id = _machine_id AND m.org_id = v_org;
  IF v_attachments IS NULL THEN RAISE EXCEPTION 'Macchinario non trovato'; END IF;

  v_component_id := NULLIF(_attachment->>'component_id', '')::UUID;
  IF v_component_id IS NOT NULL THEN
    SELECT c.name INTO v_component
      FROM public.machine_components c
     WHERE c.id = v_component_id
       AND c.machine_id = _machine_id
       AND c.org_id = v_org;
    IF v_component IS NULL THEN
      RAISE EXCEPTION 'Componente non trovato su questo macchinario';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_attachments) a
     WHERE a.value->>'url' = v_url
  ) THEN
    RETURN v_attachments;
  END IF;

  IF jsonb_array_length(v_attachments) >= 200 THEN
    RAISE EXCEPTION 'Troppi allegati su questo macchinario (max 200)';
  END IF;

  v_name := COALESCE(
    NULLIF(_attachment->>'name', ''),
    CASE WHEN v_type = 'pdf' THEN 'Documento' ELSE 'Foto dal campo' END
  );

  v_new := jsonb_build_object(
    'type',      v_type,
    'category',  v_category,
    'name',      v_name,
    'url',       v_url,
    'thumb_url', _attachment->>'thumb_url',
    'uploaded_at',      now(),
    'uploaded_by',      v_user_id,
    'uploaded_by_name', v_user_name,
    'uploaded_from',    'campo'
  );

  IF v_component_id IS NOT NULL THEN
    v_new := v_new || jsonb_build_object(
      'component_id',   v_component_id,
      'component_name', v_component
    );
  END IF;

  v_attachments := v_attachments || jsonb_build_array(v_new);

  UPDATE public.machines
     SET attachments = v_attachments, updated_at = now()
   WHERE id = _machine_id AND org_id = v_org;

  RETURN v_attachments;
END;
$$;


-- ─── 2b. create_machine_component della 021 (solo admin) ──────────
DROP FUNCTION IF EXISTS public.create_machine_component(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, UUID, JSONB);

CREATE OR REPLACE FUNCTION public.create_machine_component(
  _machine_id    UUID,
  _name          TEXT,
  _type          TEXT DEFAULT NULL,
  _serial_number TEXT DEFAULT NULL,
  _manufacturer  TEXT DEFAULT NULL,
  _model         TEXT DEFAULT NULL,
  _year          INTEGER DEFAULT NULL,
  _notes         TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  _org_id TEXT;
  _role TEXT;
  _result JSONB;
BEGIN
  SELECT org_id, role INTO _org_id, _role
    FROM public.users WHERE auth_id = auth.uid() LIMIT 1;

  IF _org_id IS NULL THEN RAISE EXCEPTION 'Profilo non trovato'; END IF;
  IF _role != 'admin' THEN RAISE EXCEPTION 'Solo admin può creare componenti'; END IF;

  INSERT INTO public.machine_components (machine_id, name, type, serial_number, manufacturer, model, year, notes, org_id)
  VALUES (_machine_id, _name, _type, _serial_number, _manufacturer, _model, _year, _notes, _org_id)
  RETURNING to_jsonb(machine_components.*) INTO _result;

  RETURN _result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_machine_component(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT) TO authenticated;


-- ─── 5. Dati di targa ─────────────────────────────────────────────
ALTER TABLE public.machines DROP CONSTRAINT IF EXISTS machines_nameplate_object;
ALTER TABLE public.machine_components DROP CONSTRAINT IF EXISTS machine_components_nameplate_object;
ALTER TABLE public.machines DROP COLUMN IF EXISTS nameplate;
ALTER TABLE public.machine_components DROP COLUMN IF EXISTS nameplate;


-- ─── 4. Autore e revisione ────────────────────────────────────────
DROP TRIGGER IF EXISTS trg_machines_author ON public.machines;
DROP TRIGGER IF EXISTS trg_machine_components_author ON public.machine_components;
DROP FUNCTION IF EXISTS public.stamp_registry_author();

DROP INDEX IF EXISTS public.idx_machines_to_review;
DROP INDEX IF EXISTS public.idx_machine_components_to_review;

ALTER TABLE public.machines
  DROP COLUMN IF EXISTS created_by,
  DROP COLUMN IF EXISTS created_by_name,
  DROP COLUMN IF EXISTS reviewed_at,
  DROP COLUMN IF EXISTS reviewed_by;
ALTER TABLE public.machine_components
  DROP COLUMN IF EXISTS created_by,
  DROP COLUMN IF EXISTS created_by_name,
  DROP COLUMN IF EXISTS reviewed_at,
  DROP COLUMN IF EXISTS reviewed_by;


-- ─── 3. Gruppi ────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS trg_component_parent ON public.machine_components;
DROP FUNCTION IF EXISTS public.check_component_parent();
DROP INDEX IF EXISTS public.idx_machine_components_parent;
ALTER TABLE public.machine_components DROP CONSTRAINT IF EXISTS machine_components_parent_id_fkey;
ALTER TABLE public.machine_components DROP COLUMN IF EXISTS parent_id;


-- ─── 2. Componenti: di nuovo solo admin ───────────────────────────
DROP POLICY IF EXISTS "comp_insert" ON public.machine_components;
DROP POLICY IF EXISTS "comp_update" ON public.machine_components;

CREATE POLICY "comp_insert" ON public.machine_components
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_my_org_id() AND public.get_my_role() = 'admin');

CREATE POLICY "comp_update" ON public.machine_components
  FOR UPDATE TO authenticated
  USING (org_id = public.get_my_org_id() AND public.get_my_role() = 'admin');


-- ─── 1. Macchine: la policy di prima ──────────────────────────────
DROP POLICY IF EXISTS "machines_select" ON public.machines;
DROP POLICY IF EXISTS "machines_insert" ON public.machines;
DROP POLICY IF EXISTS "machines_update" ON public.machines;
DROP POLICY IF EXISTS "machines_delete" ON public.machines;

DROP POLICY IF EXISTS "allow_all_machines" ON public.machines;
CREATE POLICY "allow_all_machines" ON public.machines
  FOR ALL TO authenticated
  USING (true) WITH CHECK (true);
