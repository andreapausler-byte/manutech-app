-- Rollback 077 — rimette funzioni e policy com'erano il 10/12/2026.
--
-- ATTENZIONE: riapre i buchi. Torna il profilo automatico con ruolo e org
-- dai metadati del client («Crea una nuova organizzazione» → admin di
-- 'default'), l'aggancio per email, l'auto-inserimento da operatore e il
-- cambio di org sulla propria riga. Da usare solo se un login o un invito
-- si blocca, il tempo di capire perché.

BEGIN;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $function$
BEGIN
  INSERT INTO public.users (auth_id, email, name, role, org_id, status)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'role', 'operatore'),
    COALESCE(NEW.raw_user_meta_data->>'org_id', 'default'),
    'active'
  )
  ON CONFLICT (email) DO UPDATE
  SET auth_id = EXCLUDED.auth_id,
      updated_at = now();
  RETURN NEW;
END;
$function$;
ALTER FUNCTION public.handle_new_user() RESET search_path;

CREATE OR REPLACE FUNCTION public.resolve_my_profile()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $function$
DECLARE
  _auth_id UUID := auth.uid();
  _email TEXT;
  _user RECORD;
  _result JSONB;
BEGIN
  SELECT email INTO _email FROM auth.users WHERE id = _auth_id;
  IF _email IS NULL THEN
    RAISE EXCEPTION 'Utente auth non trovato';
  END IF;
  SELECT * INTO _user FROM public.users WHERE auth_id = _auth_id LIMIT 1;
  IF _user IS NULL THEN
    SELECT * INTO _user FROM public.users WHERE lower(email) = lower(_email) AND status = 'active' LIMIT 1;
    IF _user IS NOT NULL THEN
      UPDATE public.users SET auth_id = _auth_id, updated_at = now() WHERE id = _user.id RETURNING * INTO _user;
    END IF;
  END IF;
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
$function$;
ALTER FUNCTION public.resolve_my_profile() RESET search_path;

CREATE OR REPLACE FUNCTION public.invite_user(_email text, _name text, _role text DEFAULT 'operatore'::text, _expires_hours integer DEFAULT 168)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $function$
DECLARE
  _caller_id UUID; _caller_role TEXT; _caller_org TEXT;
  _existing RECORD; _token TEXT; _expires TIMESTAMPTZ; _result JSONB;
BEGIN
  SELECT id, role, org_id INTO _caller_id, _caller_role, _caller_org FROM public.users WHERE auth_id = auth.uid() LIMIT 1;
  IF _caller_id IS NULL THEN RAISE EXCEPTION 'Profilo chiamante non trovato'; END IF;
  IF _caller_role != 'admin' THEN RAISE EXCEPTION 'Solo gli amministratori possono invitare utenti'; END IF;
  IF _role NOT IN ('operatore', 'tecnico', 'admin') THEN RAISE EXCEPTION 'Ruolo non valido: %', _role; END IF;
  IF _email IS NULL OR trim(_email) = '' THEN RAISE EXCEPTION 'Email obbligatoria'; END IF;
  IF _name IS NULL OR trim(_name) = '' THEN RAISE EXCEPTION 'Nome obbligatorio'; END IF;
  _email := lower(trim(_email));
  _token := encode(gen_random_bytes(24), 'hex');
  _expires := now() + (_expires_hours || ' hours')::interval;
  SELECT * INTO _existing FROM public.users WHERE lower(email) = _email LIMIT 1;
  IF _existing.id IS NOT NULL THEN
    IF _existing.status = 'active' THEN RAISE EXCEPTION 'Esiste già un utente attivo con questa email'; END IF;
    UPDATE public.users SET name = _name, role = _role, status = 'pending', invited_by = _caller_id, invited_at = now(),
      invite_token = _token, invite_expires_at = _expires, invite_accepted_at = NULL, updated_at = now()
     WHERE id = _existing.id RETURNING to_jsonb(users.*) INTO _result;
  ELSE
    INSERT INTO public.users (email, name, role, org_id, status, invited_by, invited_at, invite_token, invite_expires_at)
    VALUES (_email, _name, _role, _caller_org, 'pending', _caller_id, now(), _token, _expires)
    RETURNING to_jsonb(users.*) INTO _result;
  END IF;
  RETURN _result;
END;
$function$;
ALTER FUNCTION public.invite_user(text, text, text, integer) RESET search_path;

CREATE OR REPLACE FUNCTION public.get_my_org_id()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $function$ SELECT org_id FROM public.users WHERE auth_id = auth.uid() LIMIT 1 $function$;
ALTER FUNCTION public.get_my_org_id() RESET search_path;
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $function$ SELECT role FROM public.users WHERE auth_id = auth.uid() LIMIT 1 $function$;
ALTER FUNCTION public.get_my_role() RESET search_path;
CREATE OR REPLACE FUNCTION public.get_my_user_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $function$ SELECT id FROM public.users WHERE auth_id = auth.uid() LIMIT 1 $function$;
ALTER FUNCTION public.get_my_user_id() RESET search_path;

DROP POLICY IF EXISTS "users_insert_admin" ON public.users;
DROP POLICY IF EXISTS "users_insert_admin_or_self" ON public.users;
DROP POLICY IF EXISTS "users_update" ON public.users;
DROP POLICY IF EXISTS "users_delete_admin" ON public.users;

CREATE POLICY "users_insert_admin_or_self" ON public.users
  FOR INSERT TO authenticated
  WITH CHECK ((get_my_role() = ANY (ARRAY['admin'::text, 'super_admin'::text]))
              OR ((auth_id = auth.uid()) AND (role = 'operatore'::text)));

CREATE POLICY "users_update" ON public.users
  FOR UPDATE TO authenticated
  USING ((auth_id = auth.uid()) OR (get_my_role() = ANY (ARRAY['admin'::text, 'super_admin'::text])))
  WITH CHECK ((get_my_role() = ANY (ARRAY['admin'::text, 'super_admin'::text])) OR (role = get_my_role()));

CREATE POLICY "users_delete_admin" ON public.users
  FOR DELETE TO authenticated
  USING (get_my_role() = ANY (ARRAY['admin'::text, 'super_admin'::text]));

COMMIT;
