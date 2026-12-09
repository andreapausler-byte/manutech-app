-- Rollback della 073: toglie le due funzioni nuove e rimette
-- add_machine_attachment com'era nella 071 (senza FOR UPDATE).
-- La console della v5.45 ripiega da sola sul vecchio salvataggio
-- quando le due funzioni non ci sono.

DROP FUNCTION IF EXISTS public.update_machine_attachment(UUID, TEXT, JSONB);
DROP FUNCTION IF EXISTS public.remove_machine_attachment(UUID, TEXT);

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
    'foto', 'scheda_tecnica', 'schema_elettrico', 'manuale_uso', 'manuale_manutenzione',
    'intervento_esterno', 'contratto_manutenzione', 'certificato'
  ) THEN
    RAISE EXCEPTION 'Categoria non ammessa: %', v_category;
  END IF;

  -- La macchina deve esistere nella mia org: senza questo controllo il
  -- DEFINER diventerebbe una scorciatoia per scrivere su altre org.
  SELECT COALESCE(m.attachments, '[]'::jsonb) INTO v_attachments
    FROM public.machines m
   WHERE m.id = _machine_id AND m.org_id = v_org;
  IF v_attachments IS NULL THEN RAISE EXCEPTION 'Macchinario non trovato'; END IF;

  -- Componente opzionale, ma se c'è dev'essere di questa macchina.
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

GRANT EXECUTE ON FUNCTION public.add_machine_attachment(UUID, JSONB) TO authenticated;
