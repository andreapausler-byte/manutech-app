-- ╔══════════════════════════════════════════════════════════════╗
-- ║  071 — L'anagrafica macchine si aggiorna dal campo            ║
-- ║                                                                ║
-- ║  Fino alla 070 l'anagrafica la scriveva l'ufficio: il tecnico ║
-- ║  davanti a una macchina nuova o a un pezzo mai censito poteva ║
-- ║  solo segnalarlo. Da qui la aggiorna chi è in reparto, e      ║
-- ║  l'admin la rivede DOPO, non prima.                           ║
-- ║                                                                ║
-- ║  Applica:                                                     ║
-- ║   1. machines: via `allow_all_machines` (lettura e scrittura  ║
-- ║      a chiunque, di qualsiasi org). Lettura per org; crea e   ║
-- ║      modifica admin e tecnico; elimina solo admin.            ║
-- ║   2. machine_components: crea e modifica anche il tecnico     ║
-- ║      (policy + create_machine_component). Elimina solo admin. ║
-- ║   3. machine_components.parent_id — due livelli: gruppo →     ║
-- ║      pezzo (Imbottigliatrice → Riempitrice → Valvola). Un     ║
-- ║      trigger impedisce il terzo livello e i salti di macchina.║
-- ║   4. created_by / reviewed_at su macchine e componenti: chi   ║
-- ║      li ha creati, e se l'admin li ha già rivisti. Scritti    ║
-- ║      da un trigger, non dal client.                           ║
-- ║   5. nameplate (JSONB) su macchine e componenti: i dati di    ║
-- ║      targa, scritti a mano oggi e letti dalla foto domani.    ║
-- ║   6. Cartella «Schemi elettrici» (`schema_elettrico`) nella   ║
-- ║      whitelist di add_machine_attachment.                     ║
-- ║                                                                ║
-- ║  Rieseguibile: colonne, indici e vincoli si aggiungono se     ║
-- ║  mancano, policy e funzioni si ricreano.                      ║
-- ╚══════════════════════════════════════════════════════════════╝


-- ─── 1. Macchine: per org e per ruolo ──────────────────────────
-- `allow_all_machines` (USING true) lasciava leggere e scrivere le
-- macchine di tutte le org a qualsiasi utente autenticato, operatori
-- compresi. Oggi c'è una sola org e nessuno se n'è accorto; con la
-- seconda sarebbe un problema serio.
--
-- Le scritture "di servizio" (allegati, posizione sulla mappa, media
-- in evidenza) passano già da RPC SECURITY DEFINER che controllano
-- l'org da sé: non dipendono da queste policy.

ALTER TABLE public.machines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_all_machines" ON public.machines;
DROP POLICY IF EXISTS "machines_select" ON public.machines;
DROP POLICY IF EXISTS "machines_insert" ON public.machines;
DROP POLICY IF EXISTS "machines_update" ON public.machines;
DROP POLICY IF EXISTS "machines_delete" ON public.machines;

CREATE POLICY "machines_select" ON public.machines
  FOR SELECT TO authenticated
  USING (org_id = public.get_my_org_id());

CREATE POLICY "machines_insert" ON public.machines
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_my_org_id()
              AND public.get_my_role() IN ('admin', 'tecnico'));

CREATE POLICY "machines_update" ON public.machines
  FOR UPDATE TO authenticated
  USING (org_id = public.get_my_org_id()
         AND public.get_my_role() IN ('admin', 'tecnico'))
  WITH CHECK (org_id = public.get_my_org_id());

CREATE POLICY "machines_delete" ON public.machines
  FOR DELETE TO authenticated
  USING (org_id = public.get_my_org_id() AND public.get_my_role() = 'admin');


-- ─── 2. Componenti: anche il tecnico ───────────────────────────
-- La 021 li aveva chiusi agli admin, e i componenti sono rimasti
-- 12 in tutto: chi sa che dentro l'imbottigliatrice c'è un tappatore
-- è chi ci lavora. Eliminare resta admin: un pezzo cancellato si porta
-- via l'etichetta dei suoi file (062) e il legame con segnalazioni e
-- interventi (ON DELETE SET NULL).

DROP POLICY IF EXISTS "comp_insert" ON public.machine_components;
DROP POLICY IF EXISTS "comp_update" ON public.machine_components;

CREATE POLICY "comp_insert" ON public.machine_components
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_my_org_id()
              AND public.get_my_role() IN ('admin', 'tecnico'));

CREATE POLICY "comp_update" ON public.machine_components
  FOR UPDATE TO authenticated
  USING (org_id = public.get_my_org_id()
         AND public.get_my_role() IN ('admin', 'tecnico'))
  WITH CHECK (org_id = public.get_my_org_id());


-- ─── 3. Gruppi e pezzi ─────────────────────────────────────────
-- Due livelli e non un albero: sopra il gruppo c'è già la macchina, e
-- sotto il pezzo non serve altro per trovare il manuale giusto con i
-- guanti. Un albero libero diventa in fretta un labirinto.
--
-- Cancellare un gruppo non cancella i suoi pezzi: risalgono a pezzi
-- della macchina (SET NULL). Come per i file, un pezzo resta utile
-- anche quando il gruppo che lo conteneva viene riorganizzato.

ALTER TABLE public.machine_components
  ADD COLUMN IF NOT EXISTS parent_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'machine_components_parent_id_fkey') THEN
    ALTER TABLE public.machine_components
      ADD CONSTRAINT machine_components_parent_id_fkey
      FOREIGN KEY (parent_id) REFERENCES public.machine_components(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_machine_components_parent
  ON public.machine_components(parent_id) WHERE parent_id IS NOT NULL;

COMMENT ON COLUMN public.machine_components.parent_id IS
  'Gruppo a cui appartiene il pezzo (stessa macchina, un solo livello). NULL = gruppo o pezzo della macchina. v5.38';

CREATE OR REPLACE FUNCTION public.check_component_parent()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_parent_machine UUID;
  v_parent_parent  UUID;
  v_parent_name    TEXT;
BEGIN
  -- Spostare su un'altra macchina un gruppo che ha pezzi li lascerebbe
  -- appesi a una macchina che non è la loro.
  IF TG_OP = 'UPDATE' AND NEW.machine_id IS DISTINCT FROM OLD.machine_id
     AND EXISTS (SELECT 1 FROM public.machine_components c WHERE c.parent_id = NEW.id) THEN
    RAISE EXCEPTION 'Prima sposta i pezzi di «%»: un gruppo cambia macchina solo vuoto', NEW.name;
  END IF;

  IF NEW.parent_id IS NULL THEN RETURN NEW; END IF;

  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'Un pezzo non può stare dentro sé stesso';
  END IF;

  SELECT c.machine_id, c.parent_id, c.name INTO v_parent_machine, v_parent_parent, v_parent_name
    FROM public.machine_components c
   WHERE c.id = NEW.parent_id;

  IF v_parent_machine IS NULL THEN
    RAISE EXCEPTION 'Gruppo non trovato';
  END IF;
  IF v_parent_machine <> NEW.machine_id THEN
    RAISE EXCEPTION 'Il gruppo è di un altro macchinario';
  END IF;
  IF v_parent_parent IS NOT NULL THEN
    RAISE EXCEPTION 'Massimo due livelli: «%» è già un pezzo dentro un gruppo', v_parent_name;
  END IF;
  IF EXISTS (SELECT 1 FROM public.machine_components c WHERE c.parent_id = NEW.id) THEN
    RAISE EXCEPTION 'Massimo due livelli: «%» ha già dei pezzi, non può entrare in un altro gruppo', NEW.name;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_component_parent ON public.machine_components;
CREATE TRIGGER trg_component_parent
  BEFORE INSERT OR UPDATE OF parent_id, machine_id ON public.machine_components
  FOR EACH ROW EXECUTE FUNCTION public.check_component_parent();


-- ─── 4. Chi l'ha creato, e se è stato rivisto ──────────────────
-- La regola è "il tecnico crea, l'admin rivede dopo". Per rivedere
-- serve sapere cosa è nuovo: `reviewed_at` NULL = da rivedere.
--
-- Le scrive un trigger e non il client, così non si possono falsare:
--   - creato da un admin → già rivisto;
--   - creato da un tecnico → da rivedere;
--   - creato senza utente (service role, seed) → già rivisto;
--   - un non admin non può né segnare rivisto né cambiare l'autore.
-- Il trigger fissa anche `org_id` sull'org di chi scrive: il default
-- della colonna è 'default', e su un'altra org l'insert fallirebbe la
-- policy invece di finire nel posto giusto.

ALTER TABLE public.machines
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS created_by_name TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID;

ALTER TABLE public.machine_components
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS created_by_name TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID;

COMMENT ON COLUMN public.machines.reviewed_at IS
  'NULL = creata dal campo e non ancora rivista da un admin. v5.38';
COMMENT ON COLUMN public.machine_components.reviewed_at IS
  'NULL = creato dal campo e non ancora rivisto da un admin. v5.38';

-- Quello che c'è già l'ha scritto l'ufficio: è rivisto.
UPDATE public.machines
   SET reviewed_at = COALESCE(created_at, now())
 WHERE reviewed_at IS NULL AND created_by IS NULL;
UPDATE public.machine_components
   SET reviewed_at = COALESCE(created_at, now())
 WHERE reviewed_at IS NULL AND created_by IS NULL;

CREATE INDEX IF NOT EXISTS idx_machines_to_review
  ON public.machines(org_id) WHERE reviewed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_machine_components_to_review
  ON public.machine_components(org_id) WHERE reviewed_at IS NULL;

CREATE OR REPLACE FUNCTION public.stamp_registry_author()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id   UUID;
  v_name TEXT;
  v_role TEXT;
  v_org  TEXT;
BEGIN
  SELECT u.id, u.name, u.role, u.org_id INTO v_id, v_name, v_role, v_org
    FROM public.users u WHERE u.auth_id = auth.uid() LIMIT 1;

  IF TG_OP = 'INSERT' THEN
    IF v_id IS NULL THEN
      -- Service role o seed: nessuno da rivedere.
      NEW.reviewed_at := COALESCE(NEW.reviewed_at, now());
      RETURN NEW;
    END IF;

    NEW.org_id          := v_org;
    NEW.created_by      := v_id;
    NEW.created_by_name := v_name;
    IF v_role = 'admin' THEN
      NEW.reviewed_at := now();
      NEW.reviewed_by := v_id;
    ELSE
      NEW.reviewed_at := NULL;
      NEW.reviewed_by := NULL;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE: l'autore non cambia mai; la revisione la segna solo l'admin.
  NEW.created_by      := OLD.created_by;
  NEW.created_by_name := OLD.created_by_name;
  IF v_id IS NOT NULL AND v_role IS DISTINCT FROM 'admin' THEN
    NEW.reviewed_at := OLD.reviewed_at;
    NEW.reviewed_by := OLD.reviewed_by;
  ELSIF v_id IS NOT NULL
        AND NEW.reviewed_at IS NOT NULL
        AND NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
    NEW.reviewed_by := v_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_machines_author ON public.machines;
CREATE TRIGGER trg_machines_author
  BEFORE INSERT OR UPDATE ON public.machines
  FOR EACH ROW EXECUTE FUNCTION public.stamp_registry_author();

DROP TRIGGER IF EXISTS trg_machine_components_author ON public.machine_components;
CREATE TRIGGER trg_machine_components_author
  BEFORE INSERT OR UPDATE ON public.machine_components
  FOR EACH ROW EXECUTE FUNCTION public.stamp_registry_author();


-- ─── 5. Dati di targa ──────────────────────────────────────────
-- Un campo solo, JSONB, perché la targa di una pompa e quella di un
-- quadro non hanno le stesse voci (potenza, tensione, portata, IP,
-- pressione…). Le colonne fisse (costruttore, modello, matricola,
-- anno) restano quelle dove si cerca; qui c'è tutto il resto.
--
--   nameplate = {
--     text,                 -- trascrizione libera, scritta a mano
--     fields: {k: v, ...},  -- voci strutturate (lettura AI, fase 3)
--     photo_url,            -- la foto della targa, se c'è
--     source,               -- 'manuale' | 'ai'
--     updated_at, updated_by, updated_by_name
--   }

ALTER TABLE public.machines
  ADD COLUMN IF NOT EXISTS nameplate JSONB DEFAULT NULL;
ALTER TABLE public.machine_components
  ADD COLUMN IF NOT EXISTS nameplate JSONB DEFAULT NULL;

COMMENT ON COLUMN public.machines.nameplate IS
  'Dati di targa: {text, fields, photo_url, source, updated_at, updated_by, updated_by_name}. v5.38';
COMMENT ON COLUMN public.machine_components.nameplate IS
  'Dati di targa: {text, fields, photo_url, source, updated_at, updated_by, updated_by_name}. v5.38';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'machines_nameplate_object') THEN
    ALTER TABLE public.machines ADD CONSTRAINT machines_nameplate_object
      CHECK (nameplate IS NULL OR jsonb_typeof(nameplate) = 'object');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'machine_components_nameplate_object') THEN
    ALTER TABLE public.machine_components ADD CONSTRAINT machine_components_nameplate_object
      CHECK (nameplate IS NULL OR jsonb_typeof(nameplate) = 'object');
  END IF;
END $$;


-- ─── 2b. create_machine_component: tecnico e gruppo ────────────
-- Rimpiazza la versione della 021. Cambia la firma (nuovo `_parent_id`
-- e `_nameplate`): si toglie la vecchia, altrimenti una chiamata senza
-- i parametri nuovi sarebbe ambigua tra le due.
--
-- In più: la macchina deve essere della mia org. La 021 non lo
-- controllava, e da DEFINER un id di un'altra org passava.

DROP FUNCTION IF EXISTS public.create_machine_component(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT);

CREATE OR REPLACE FUNCTION public.create_machine_component(
  _machine_id    UUID,
  _name          TEXT,
  _type          TEXT DEFAULT NULL,
  _serial_number TEXT DEFAULT NULL,
  _manufacturer  TEXT DEFAULT NULL,
  _model         TEXT DEFAULT NULL,
  _year          INTEGER DEFAULT NULL,
  _notes         TEXT DEFAULT NULL,
  _parent_id     UUID DEFAULT NULL,
  _nameplate     JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org    TEXT;
  v_role   TEXT;
  v_sort   INTEGER;
  v_result JSONB;
BEGIN
  SELECT u.org_id, u.role INTO v_org, v_role
    FROM public.users u WHERE u.auth_id = auth.uid() LIMIT 1;

  IF v_org IS NULL THEN RAISE EXCEPTION 'Profilo non trovato'; END IF;
  IF v_role NOT IN ('admin', 'tecnico') THEN
    RAISE EXCEPTION 'Solo tecnici e admin possono aggiungere componenti';
  END IF;
  IF NULLIF(btrim(_name), '') IS NULL THEN
    RAISE EXCEPTION 'Il nome del componente è obbligatorio';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.machines m WHERE m.id = _machine_id AND m.org_id = v_org
  ) THEN
    RAISE EXCEPTION 'Macchinario non trovato';
  END IF;

  -- In coda al suo livello: i pezzi nuovi non scavalcano quelli che
  -- l'ufficio ha già messo in ordine.
  SELECT COALESCE(MAX(c.sort_order), 0) + 1 INTO v_sort
    FROM public.machine_components c
   WHERE c.machine_id = _machine_id
     AND c.parent_id IS NOT DISTINCT FROM _parent_id;

  INSERT INTO public.machine_components
    (machine_id, name, type, serial_number, manufacturer, model, year, notes,
     parent_id, nameplate, sort_order, org_id)
  VALUES
    (_machine_id, btrim(_name), _type, _serial_number, _manufacturer, _model, _year, _notes,
     _parent_id, _nameplate, v_sort, v_org)
  RETURNING to_jsonb(machine_components.*) INTO v_result;

  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_machine_component(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, UUID, JSONB) TO authenticated;


-- ─── 6. Cartella «Schemi elettrici» ────────────────────────────
-- Il documento che il tecnico cerca di più davanti al quadro, finora
-- sepolto tra i datasheet in «Schede tecniche». Rimpiazza la versione
-- della 062: unica differenza, `schema_elettrico` nella whitelist.
-- Stessa lista di src/lib/machineDocCategories.js.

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
