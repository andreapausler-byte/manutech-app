-- Migration 073 — File della macchina: ogni modifica tocca solo il suo file
--
-- Fino alla 072 la console riscriveva tutto l'elenco dei file della
-- macchina (machines.attachments) a ogni stella, eliminazione o
-- caricamento, partendo dall'elenco che aveva sullo schermo. Due
-- effetti, visti in produzione:
--   - trascinando 5 file insieme se ne salvava uno solo: i 5 caricamenti
--     partivano dallo stesso elenco e ognuno cancellava gli altri;
--   - con la scheda aperta in console, una foto caricata dal telefono
--     spariva alla prima stella o al primo file caricato in console.
--
-- Da qui ogni modifica passa da una funzione che legge l'elenco del
-- momento, con la riga bloccata (FOR UPDATE), e cambia solo il file
-- indicato dal suo URL:
--   1. update_machine_attachment — stella, cartella, nome;
--   2. remove_machine_attachment — toglie un file dalla scheda;
--   3. add_machine_attachment    — quella della 071, con il blocco.
--
-- Permessi come machines_update (071): admin e tecnico della stessa org.
-- Eliminare toglie il file dalla scheda, non dall'archivio: lo stesso
-- file può stare anche in un ticket, in una chat o in un intervento
-- (le foto promosse con la stella, le foto di chiusura).
--
-- Nessun dato toccato. Rollback: 073_machine_attachment_edit_down.sql.


-- ─── 1. Stella, cartella, nome di un file ──────────────────────
-- `_changes` accetta solo queste chiavi, le altre si ignorano:
--   is_favorite  boolean
--   category     una delle cartelle (stessa lista della 071 e di
--                src/lib/machineDocCategories.js)
--   name         testo, 1–200 caratteri
CREATE OR REPLACE FUNCTION public.update_machine_attachment(
  _machine_id UUID,
  _url        TEXT,
  _changes    JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org         TEXT;
  v_role        TEXT;
  v_attachments JSONB;
  v_patch       JSONB := '{}'::jsonb;
  v_category    TEXT;
  v_name        TEXT;
BEGIN
  SELECT u.org_id, u.role INTO v_org, v_role
    FROM public.users u WHERE u.auth_id = auth.uid() LIMIT 1;
  IF v_org IS NULL THEN RAISE EXCEPTION 'Profilo non trovato'; END IF;
  IF v_role NOT IN ('admin', 'tecnico') THEN
    RAISE EXCEPTION 'Solo tecnici e amministratori modificano i file della macchina';
  END IF;

  IF NULLIF(_url, '') IS NULL THEN RAISE EXCEPTION 'URL allegato mancante'; END IF;

  IF _changes ? 'is_favorite' THEN
    IF jsonb_typeof(_changes->'is_favorite') <> 'boolean' THEN
      RAISE EXCEPTION 'is_favorite deve essere vero o falso';
    END IF;
    v_patch := v_patch || jsonb_build_object('is_favorite', _changes->'is_favorite');
  END IF;

  IF _changes ? 'category' THEN
    v_category := NULLIF(_changes->>'category', '');
    IF v_category IS NULL OR v_category NOT IN (
      'foto', 'scheda_tecnica', 'schema_elettrico', 'manuale_uso', 'manuale_manutenzione',
      'intervento_esterno', 'contratto_manutenzione', 'certificato'
    ) THEN
      RAISE EXCEPTION 'Categoria non ammessa: %', COALESCE(v_category, '(vuota)');
    END IF;
    v_patch := v_patch || jsonb_build_object('category', v_category);
  END IF;

  IF _changes ? 'name' THEN
    v_name := btrim(COALESCE(_changes->>'name', ''));
    IF v_name = '' THEN RAISE EXCEPTION 'Il nome del file non può essere vuoto'; END IF;
    IF length(v_name) > 200 THEN RAISE EXCEPTION 'Nome troppo lungo (max 200 caratteri)'; END IF;
    v_patch := v_patch || jsonb_build_object('name', v_name);
  END IF;

  SELECT COALESCE(m.attachments, '[]'::jsonb) INTO v_attachments
    FROM public.machines m
   WHERE m.id = _machine_id AND m.org_id = v_org
     FOR UPDATE;
  IF v_attachments IS NULL THEN RAISE EXCEPTION 'Macchinario non trovato'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_attachments) a WHERE a.value->>'url' = _url
  ) THEN
    RAISE EXCEPTION 'File non trovato su questo macchinario';
  END IF;

  IF v_patch = '{}'::jsonb THEN RETURN v_attachments; END IF;

  SELECT COALESCE(jsonb_agg(
           CASE WHEN a.value->>'url' = _url THEN a.value || v_patch ELSE a.value END
           ORDER BY a.ord), '[]'::jsonb)
    INTO v_attachments
    FROM jsonb_array_elements(v_attachments) WITH ORDINALITY a(value, ord);

  UPDATE public.machines
     SET attachments = v_attachments, updated_at = now()
   WHERE id = _machine_id AND org_id = v_org;

  RETURN v_attachments;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_machine_attachment(UUID, TEXT, JSONB) TO authenticated;


-- ─── 2. Togliere un file dalla scheda ──────────────────────────
-- Idempotente: se il file non c'è più (l'ha già tolto qualcun altro)
-- ritorna l'elenco com'è.
CREATE OR REPLACE FUNCTION public.remove_machine_attachment(
  _machine_id UUID,
  _url        TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org         TEXT;
  v_role        TEXT;
  v_attachments JSONB;
BEGIN
  SELECT u.org_id, u.role INTO v_org, v_role
    FROM public.users u WHERE u.auth_id = auth.uid() LIMIT 1;
  IF v_org IS NULL THEN RAISE EXCEPTION 'Profilo non trovato'; END IF;
  IF v_role NOT IN ('admin', 'tecnico') THEN
    RAISE EXCEPTION 'Solo tecnici e amministratori modificano i file della macchina';
  END IF;

  IF NULLIF(_url, '') IS NULL THEN RAISE EXCEPTION 'URL allegato mancante'; END IF;

  SELECT COALESCE(m.attachments, '[]'::jsonb) INTO v_attachments
    FROM public.machines m
   WHERE m.id = _machine_id AND m.org_id = v_org
     FOR UPDATE;
  IF v_attachments IS NULL THEN RAISE EXCEPTION 'Macchinario non trovato'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_attachments) a WHERE a.value->>'url' = _url
  ) THEN
    RETURN v_attachments;
  END IF;

  SELECT COALESCE(jsonb_agg(a.value ORDER BY a.ord), '[]'::jsonb)
    INTO v_attachments
    FROM jsonb_array_elements(v_attachments) WITH ORDINALITY a(value, ord)
   WHERE a.value->>'url' <> _url;

  UPDATE public.machines
     SET attachments = v_attachments, updated_at = now()
   WHERE id = _machine_id AND org_id = v_org;

  RETURN v_attachments;
END;
$$;

GRANT EXECUTE ON FUNCTION public.remove_machine_attachment(UUID, TEXT) TO authenticated;


-- ─── 3. add_machine_attachment con la riga bloccata ────────────
-- Copia della 071, con un solo cambiamento: FOR UPDATE sulla lettura
-- dell'elenco, così un caricamento dal telefono e uno dalla console
-- nello stesso istante entrano tutti e due.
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
   WHERE m.id = _machine_id AND m.org_id = v_org
     FOR UPDATE;  -- 073: due caricamenti insieme non si cancellano a vicenda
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
