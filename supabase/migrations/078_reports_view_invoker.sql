-- ╔══════════════════════════════════════════════════════════════╗
-- ║  Migration 078 — La vista reports_with_planning rispetta le   ║
-- ║  regole di chi legge                                           ║
-- ║                                                                ║
-- ║  reports_with_planning (055) è una vista su reports,           ║
-- ║  intervention_reports e interventions. Creata dal proprietario ║
-- ║  (postgres) senza security_invoker, girava con i suoi permessi:║
-- ║  le policy di quelle tabelle (075 per reports) non valevano.   ║
-- ║  E anon e authenticated avevano SELECT: con la sola chiave     ║
-- ║  pubblica dell'app (è nel codice del sito), senza account, si  ║
-- ║  leggevano tutte le segnalazioni, con descrizioni, nomi e link ║
-- ║  delle foto. Il linter di Supabase la segna come ERROR         ║
-- ║  (security_definer_view).                                      ║
-- ║                                                                ║
-- ║  Dopo la 078:                                                  ║
-- ║  1. la vista gira con i permessi di chi legge                  ║
-- ║     (security_invoker, PostgreSQL 15+; il database è il 17):   ║
-- ║     ognuno vede le segnalazioni, gli interventi e i legami     ║
-- ║     della propria org, cioè le stesse righe di prima per chi   ║
-- ║     lavora in Birra Amarcord;                                  ║
-- ║  2. anon non la legge più (la lista admin la legge solo dopo   ║
-- ║     il login);                                                 ║
-- ║  3. check_maintenance_deadlines la lancia solo pg_cron (065):  ║
-- ║     un utente, o chiunque con la chiave pubblica, poteva       ║
-- ║     chiamarla e far partire in anticipo gli avvisi di          ║
-- ║     scadenza. Non la chiama nient'altro.                       ║
-- ║                                                                ║
-- ║  Nessun dato toccato. Rieseguibile.                            ║
-- ║  Rollback: 078_reports_view_invoker_down.sql                   ║
-- ╚══════════════════════════════════════════════════════════════╝

BEGIN;

ALTER VIEW public.reports_with_planning SET (security_invoker = true);
REVOKE ALL ON public.reports_with_planning FROM anon;

REVOKE EXECUTE ON FUNCTION public.check_maintenance_deadlines() FROM PUBLIC, anon, authenticated;

COMMIT;
