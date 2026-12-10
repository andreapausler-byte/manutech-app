-- ╔══════════════════════════════════════════════════════════════╗
-- ║  Migration 077 — Si entra in un'organizzazione solo su        ║
-- ║  invito, e nessuno si cambia ruolo o organizzazione da solo   ║
-- ║                                                                ║
-- ║  Sul database (verificato il 10/12/2026) c'era la              ║
-- ║  handle_new_user della 031: a OGNI nuovo account Supabase      ║
-- ║  creava un profilo attivo, con ruolo e organizzazione presi    ║
-- ║  dai metadati che manda il client:                             ║
-- ║    role   = metadati.role,   se manca 'operatore'              ║
-- ║    org_id = metadati.org_id, se manca 'default'                ║
-- ║  e, se l'email esisteva già fra i profili, ci agganciava il    ║
-- ║  nuovo account. Le migration 032-035 (organizzazioni) non sono ║
-- ║  mai state eseguite, quindi:                                   ║
-- ║                                                                ║
-- ║  · «Crea una nuova organizzazione», sulla pagina di login,     ║
-- ║    manda role = 'admin' e nessun org_id: chi lo usa diventa    ║
-- ║    ADMIN ATTIVO dell'organizzazione 'default', Birra Amarcord. ║
-- ║    Nessuno l'ha ancora fatto (nessun account ha i dati di      ║
-- ║    quel modulo).                                               ║
-- ║  · Iscriversi con l'email di uno dei 14 fornitori (o dei 6     ║
-- ║    tecnici di marzo mai entrati) dava quel profilo, attivo:    ║
-- ║    lo agganciavano sia il trigger sia resolve_my_profile.      ║
-- ║  · users_insert_admin_or_self lasciava a un account senza      ║
-- ║    profilo crearsene uno da 'operatore' nell'org che voleva.   ║
-- ║  · users_update e users_delete_admin non guardavano l'org: li  ║
-- ║    fermava solo, di riflesso, la policy di lettura             ║
-- ║    (users_select_same_org). Dalla 077 la regola è scritta.     ║
-- ║                                                                ║
-- ║  Dopo la 077 vale quello che la 029 («invite only») voleva:    ║
-- ║  1. handle_new_user non crea e non aggancia più niente. Il     ║
-- ║     profilo lo crea l'admin con invite_user, lo aggancia        ║
-- ║     accept_invite, che controlla token, scadenza ed email.     ║
-- ║  2. resolve_my_profile riconosce l'account solo per auth_id:   ║
-- ║     niente più aggancio per email.                              ║
-- ║  3. invite_user può invitare anche un profilo attivo che non   ║
-- ║     ha mai fatto login (i 6 tecnici di marzo, un fornitore),   ║
-- ║     ma non uno di un'altra organizzazione.                     ║
-- ║  4. get_my_org_id, get_my_role, get_my_user_id rispondono solo ║
-- ║     per i profili attivi: un utente disabilitato perde         ║
-- ║     l'accesso ai dati anche se il suo login esiste ancora.     ║
-- ║  5. users: inserire e cancellare solo l'admin, nella sua org;  ║
-- ║     modificare: la propria riga (senza cambiare ruolo, org,    ║
-- ║     login o stato) o, se admin, le righe della propria org.    ║
-- ║                                                                ║
-- ║  Per chi lavora oggi non cambia niente: i 19 profili con login ║
-- ║  sono tutti attivi e già agganciati per auth_id. Cambia per    ║
-- ║  chi arriva: si entra solo dal link d'invito. «Crea una nuova  ║
-- ║  organizzazione» risponde «Account non autorizzato. Richiedi   ║
-- ║  un invito»; un utente aggiunto a mano dal pannello Supabase   ║
-- ║  non ha più un profilo automatico: va invitato dall'app.       ║
-- ║                                                                ║
-- ║  Nessun dato toccato. Rieseguibile.                            ║
-- ║  Rollback: 077_invite_only_membership_down.sql                 ║
-- ╚══════════════════════════════════════════════════════════════╝

BEGIN;

-- ─── 1. Nuovo account: nessun profilo automatico ───────────────
-- Il trigger on_auth_user_created resta (lo toglie solo il pannello di
-- Supabase, e il rollback lo ritrova); la funzione non fa più niente.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Invite-only (029): il profilo nasce da invite_user e si aggancia
  -- con accept_invite. Ruolo e organizzazione non arrivano mai dai
  -- metadati del client.
  RETURN NEW;
END;
$$;


-- ─── 2. Riconoscere l'account: solo per auth_id ────────────────
CREATE OR REPLACE FUNCTION public.resolve_my_profile()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _auth_id UUID := auth.uid();
  _user RECORD;
  _result JSONB;
BEGIN
  IF _auth_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = _auth_id) THEN
    RAISE EXCEPTION 'Utente auth non trovato';
  END IF;

  SELECT * INTO _user FROM public.users WHERE auth_id = _auth_id LIMIT 1;

  IF _user IS NULL THEN
    RAISE EXCEPTION 'Account non autorizzato. Richiedi un invito all''amministratore.';
  END IF;

  IF _user.status = 'pending' THEN
    RAISE EXCEPTION 'Account in attesa di attivazione';
  ELSIF _user.status = 'disabled' THEN
    RAISE EXCEPTION 'Account disabilitato. Contatta l''amministratore.';
  END IF;

  SELECT to_jsonb(u.*) INTO _result FROM public.users u WHERE u.id = _user.id;
  RETURN _result;
END;
$$;


-- ─── 3. Invitare: anche chi non è mai entrato, mai un'altra org ─
CREATE OR REPLACE FUNCTION public.invite_user(
  _email TEXT,
  _name TEXT,
  _role TEXT DEFAULT 'operatore',
  _expires_hours INTEGER DEFAULT 168
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _caller_id UUID;
  _caller_role TEXT;
  _caller_org TEXT;
  _existing RECORD;
  _token TEXT;
  _expires TIMESTAMPTZ;
  _result JSONB;
BEGIN
  SELECT id, role, org_id INTO _caller_id, _caller_role, _caller_org
    FROM public.users
   WHERE auth_id = auth.uid() AND status = 'active'
   LIMIT 1;

  IF _caller_id IS NULL THEN
    RAISE EXCEPTION 'Profilo chiamante non trovato';
  END IF;
  IF _caller_role != 'admin' THEN
    RAISE EXCEPTION 'Solo gli amministratori possono invitare utenti';
  END IF;
  IF _role NOT IN ('operatore', 'tecnico', 'admin') THEN
    RAISE EXCEPTION 'Ruolo non valido: %', _role;
  END IF;
  IF _email IS NULL OR trim(_email) = '' THEN
    RAISE EXCEPTION 'Email obbligatoria';
  END IF;
  IF _name IS NULL OR trim(_name) = '' THEN
    RAISE EXCEPTION 'Nome obbligatorio';
  END IF;

  _email := lower(trim(_email));
  _token := encode(gen_random_bytes(24), 'hex');
  _expires := now() + (_expires_hours || ' hours')::interval;

  SELECT * INTO _existing FROM public.users WHERE lower(email) = _email LIMIT 1;

  IF _existing.id IS NOT NULL THEN
    IF _existing.org_id IS DISTINCT FROM _caller_org THEN
      RAISE EXCEPTION 'Questa email appartiene a un''altra organizzazione';
    END IF;
    -- Attivo e già entrato almeno una volta: non c'è niente da invitare.
    -- Attivo ma mai entrato (profilo creato a mano, fornitore): si invita.
    IF _existing.status = 'active' AND _existing.auth_id IS NOT NULL THEN
      RAISE EXCEPTION 'Esiste già un utente attivo con questa email';
    END IF;

    UPDATE public.users
       SET name = _name,
           role = _role,
           status = 'pending',
           invited_by = _caller_id,
           invited_at = now(),
           invite_token = _token,
           invite_expires_at = _expires,
           invite_accepted_at = NULL,
           updated_at = now()
     WHERE id = _existing.id
    RETURNING to_jsonb(users.*) INTO _result;
  ELSE
    INSERT INTO public.users (
      email, name, role, org_id, status,
      invited_by, invited_at, invite_token, invite_expires_at
    ) VALUES (
      _email, _name, _role, _caller_org, 'pending',
      _caller_id, now(), _token, _expires
    )
    RETURNING to_jsonb(users.*) INTO _result;
  END IF;

  RETURN _result;
END;
$$;


-- ─── 4. Chi sono io: solo i profili attivi ─────────────────────
-- Usate da quasi tutte le policy. status è NOT NULL DEFAULT 'active'.
CREATE OR REPLACE FUNCTION public.get_my_org_id()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT org_id FROM public.users WHERE auth_id = auth.uid() AND status = 'active' LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.users WHERE auth_id = auth.uid() AND status = 'active' LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.get_my_user_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.users WHERE auth_id = auth.uid() AND status = 'active' LIMIT 1
$$;


-- ─── 5. Tabella users ──────────────────────────────────────────
-- Dentro le policy get_my_*() legge la riga com'era prima della
-- modifica: «org_id = get_my_org_id()» nel WITH CHECK vuol dire «la
-- stessa org di prima», «role = get_my_role()» «lo stesso ruolo».
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users_insert_admin_or_self" ON public.users;
DROP POLICY IF EXISTS "users_insert_admin" ON public.users;
DROP POLICY IF EXISTS "users_update" ON public.users;
DROP POLICY IF EXISTS "users_delete_admin" ON public.users;

CREATE POLICY "users_insert_admin" ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role() IN ('admin', 'super_admin')
              AND org_id = public.get_my_org_id());

CREATE POLICY "users_update" ON public.users
  FOR UPDATE TO authenticated
  USING (auth_id = auth.uid()
         OR (public.get_my_role() IN ('admin', 'super_admin')
             AND org_id = public.get_my_org_id()))
  WITH CHECK (org_id = public.get_my_org_id()
              AND (public.get_my_role() IN ('admin', 'super_admin')
                   OR (auth_id = auth.uid()
                       AND role = public.get_my_role()
                       AND status = 'active')));

CREATE POLICY "users_delete_admin" ON public.users
  FOR DELETE TO authenticated
  USING (public.get_my_role() IN ('admin', 'super_admin')
         AND org_id = public.get_my_org_id());

-- users_select_same_org (org_id = get_my_org_id()) resta com'è.

COMMIT;
