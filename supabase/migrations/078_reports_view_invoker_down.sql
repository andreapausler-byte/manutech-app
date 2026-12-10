-- Rollback 078 — rimette reports_with_planning e check_maintenance_deadlines
-- come il 10/12/2026. RIAPRE IL BUCO: senza account si leggono tutte le
-- segnalazioni dalla vista. Da usare solo se la lista segnalazioni si blocca.

BEGIN;

ALTER VIEW public.reports_with_planning RESET (security_invoker);
GRANT ALL ON public.reports_with_planning TO anon;

GRANT EXECUTE ON FUNCTION public.check_maintenance_deadlines() TO PUBLIC, anon, authenticated;

COMMIT;
