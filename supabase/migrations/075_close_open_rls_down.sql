-- Rollback 075 — rimette le policy aperte com'erano il 10/12/2026.
--
-- ATTENZIONE: riapre il buco. Chiunque abbia un account del progetto,
-- anche senza profilo, torna a poter leggere, modificare e cancellare
-- segnalazioni, chat, attività e notifiche di tutte le organizzazioni.
-- Da usare solo se dopo la 075 qualcosa nell'app si blocca, il tempo di
-- capire quale regola manca e correggerla con una 076.

BEGIN;

-- Segnalazioni (reports_delete c'era già prima della 075 e resta)
DROP POLICY IF EXISTS "reports_select" ON public.reports;
DROP POLICY IF EXISTS "reports_insert" ON public.reports;
DROP POLICY IF EXISTS "reports_update" ON public.reports;
DROP POLICY IF EXISTS "allow_all_reports" ON public.reports;
CREATE POLICY "allow_all_reports" ON public.reports
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Chat (comments_update e comments_delete c'erano già e restano)
DROP POLICY IF EXISTS "comments_select" ON public.comments;
DROP POLICY IF EXISTS "comments_insert" ON public.comments;
DROP POLICY IF EXISTS "allow_all_comments" ON public.comments;
CREATE POLICY "allow_all_comments" ON public.comments
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Attività
DROP POLICY IF EXISTS "activities_select" ON public.activities;
DROP POLICY IF EXISTS "activities_insert" ON public.activities;
DROP POLICY IF EXISTS "allow_all_activities" ON public.activities;
CREATE POLICY "allow_all_activities" ON public.activities
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Notifiche
DROP POLICY IF EXISTS "notif_select" ON public.notifications;
DROP POLICY IF EXISTS "notif_insert" ON public.notifications;
DROP POLICY IF EXISTS "notif_update" ON public.notifications;
DROP POLICY IF EXISTS "allow_all_notifications" ON public.notifications;
CREATE POLICY "allow_all_notifications" ON public.notifications
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- report_reads
DROP POLICY IF EXISTS "report_reads_own" ON public.report_reads;
DROP POLICY IF EXISTS "Users can track reads" ON public.report_reads;
DROP POLICY IF EXISTS "Reads can read all" ON public.report_reads;
DROP POLICY IF EXISTS "Users can update own reads" ON public.report_reads;
CREATE POLICY "Users can track reads" ON public.report_reads
  FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Reads can read all" ON public.report_reads
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can update own reads" ON public.report_reads
  FOR UPDATE TO authenticated USING (true);

COMMIT;
