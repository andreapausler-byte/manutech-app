-- ╔══════════════════════════════════════════════════════════════╗
-- ║  Migration 075 — Policy chiuse su segnalazioni, chat,        ║
-- ║  attività e notifiche                                         ║
-- ║                                                                ║
-- ║  Sul database c'erano quattro policy create a mano, fuori     ║
-- ║  dalle migration, che lasciavano fare TUTTO a QUALSIASI       ║
-- ║  utente autenticato:                                           ║
-- ║    allow_all_reports, allow_all_comments,                     ║
-- ║    allow_all_activities, allow_all_notifications              ║
-- ║  (FOR ALL TO authenticated USING (true) WITH CHECK (true)),   ║
-- ║  più tre policy aperte su report_reads.                        ║
-- ║                                                                ║
-- ║  «Autenticato» vuol dire: chiunque abbia un account Supabase  ║
-- ║  del progetto, anche senza profilo in `users` e quindi senza  ║
-- ║  organizzazione. Al 10/12/2026 ce n'è uno (creato il 3/3,     ║
-- ║  mai usato dopo). Un account così poteva leggere, modificare  ║
-- ║  e cancellare tutte le segnalazioni, le chat, lo storico e    ║
-- ║  le notifiche. E siccome le policy si sommano (OR),           ║
-- ║  allow_all_reports annullava anche reports_delete (solo       ║
-- ║  admin): un operatore poteva cancellare una segnalazione       ║
-- ║  chiamando l'API.                                              ║
-- ║                                                                ║
-- ║  Dopo la 075 vale la regola di sempre, quella di schema.sql   ║
-- ║  e della 071 per le macchine: ognuno vede e scrive solo        ║
-- ║  nella propria organizzazione.                                 ║
-- ║    reports        vedere e aprire: tutta l'org                 ║
-- ║                   modificare: tecnici e admin; l'operatore     ║
-- ║                   solo le sue (come già fa l'app)              ║
-- ║                   cancellare: solo admin (reports_delete)      ║
-- ║    comments       vedere e scrivere: tutta l'org               ║
-- ║                   correggere e cancellare: il proprio, o       ║
-- ║                   l'admin (comments_update/_delete, invariate) ║
-- ║    activities     vedere e aggiungere: tutta l'org; nessuno    ║
-- ║                   le modifica o le cancella (è lo storico)     ║
-- ║    notifications  vedere e segnare lette: le proprie e         ║
-- ║                   quelle a tutti; mandarne: nella propria org; ║
-- ║                   cancellarle: nessuno                         ║
-- ║    report_reads   solo le proprie righe (tabella non più       ║
-- ║                   usata dall'app: 0 righe)                     ║
-- ║                                                                ║
-- ║  Per chi lavora nell'organizzazione non cambia niente: sono    ║
-- ║  le stesse cose che l'app già permette. Le scritture "di       ║
-- ║  servizio" (modifica e cancellazione dei messaggi, unione dei  ║
-- ║  ticket, ricambi, scadenze, ManuCoin, push) passano da         ║
-- ║  funzioni SECURITY DEFINER e non dipendono da queste policy.   ║
-- ║  guest-chat, riepilogo settimanale e ingest-knowledge usano    ║
-- ║  la chiave di servizio. Il server MCP e l'assistente usano il  ║
-- ║  token dell'utente: per loro vale quanto sopra.                ║
-- ║                                                                ║
-- ║  Nessun dato toccato. Rieseguibile.                            ║
-- ║  Rollback: 075_close_open_rls_down.sql (rimette le policy      ║
-- ║  aperte com'erano: da usare solo se qualcosa si blocca).       ║
-- ╚══════════════════════════════════════════════════════════════╝

BEGIN;

-- ─── 1. Segnalazioni ───────────────────────────────────────────
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_all_reports" ON public.reports;
DROP POLICY IF EXISTS "reports_select" ON public.reports;
DROP POLICY IF EXISTS "reports_insert" ON public.reports;
DROP POLICY IF EXISTS "reports_update" ON public.reports;
DROP POLICY IF EXISTS "reports_delete" ON public.reports;

CREATE POLICY "reports_select" ON public.reports
  FOR SELECT TO authenticated
  USING (org_id = public.get_my_org_id());

CREATE POLICY "reports_insert" ON public.reports
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_my_org_id());

-- Tecnici e admin tutte; l'operatore le sue. Nell'app l'operatore non
-- ha tasti per cambiare stato, foto o chiusura delle segnalazioni altrui.
CREATE POLICY "reports_update" ON public.reports
  FOR UPDATE TO authenticated
  USING (org_id = public.get_my_org_id()
         AND (public.get_my_role() IN ('admin', 'tecnico')
              OR created_by = public.get_my_user_id()))
  WITH CHECK (org_id = public.get_my_org_id());

CREATE POLICY "reports_delete" ON public.reports
  FOR DELETE TO authenticated
  USING (org_id = public.get_my_org_id() AND public.get_my_role() = 'admin');


-- ─── 2. Chat delle segnalazioni ────────────────────────────────
-- comments_update e comments_delete (il proprio messaggio, o l'admin)
-- restano come sono: mancavano solo lettura e scrittura.
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_all_comments" ON public.comments;
DROP POLICY IF EXISTS "comments_select" ON public.comments;
DROP POLICY IF EXISTS "comments_insert" ON public.comments;

CREATE POLICY "comments_select" ON public.comments
  FOR SELECT TO authenticated
  USING (org_id = public.get_my_org_id());

CREATE POLICY "comments_insert" ON public.comments
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_my_org_id());


-- ─── 3. Storico attività ───────────────────────────────────────
ALTER TABLE public.activities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_all_activities" ON public.activities;
DROP POLICY IF EXISTS "activities_select" ON public.activities;
DROP POLICY IF EXISTS "activities_insert" ON public.activities;

CREATE POLICY "activities_select" ON public.activities
  FOR SELECT TO authenticated
  USING (org_id = public.get_my_org_id());

CREATE POLICY "activities_insert" ON public.activities
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_my_org_id());


-- ─── 4. Notifiche ──────────────────────────────────────────────
-- Una notifica a tutti (target_user NULL) segnata come letta resta
-- letta per tutti: è il comportamento di oggi (markAllNotificationsRead),
-- la 075 non lo cambia.
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_all_notifications" ON public.notifications;
DROP POLICY IF EXISTS "notif_select" ON public.notifications;
DROP POLICY IF EXISTS "notif_insert" ON public.notifications;
DROP POLICY IF EXISTS "notif_update" ON public.notifications;

CREATE POLICY "notif_select" ON public.notifications
  FOR SELECT TO authenticated
  USING (org_id = public.get_my_org_id()
         AND (target_user = public.get_my_user_id() OR target_user IS NULL));

-- Chi fa un'azione avvisa i colleghi: si scrive per altri, ma solo
-- nella propria org.
CREATE POLICY "notif_insert" ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.get_my_org_id());

CREATE POLICY "notif_update" ON public.notifications
  FOR UPDATE TO authenticated
  USING (org_id = public.get_my_org_id()
         AND (target_user = public.get_my_user_id() OR target_user IS NULL))
  WITH CHECK (org_id = public.get_my_org_id());


-- ─── 5. report_reads (non più usata: le letture sono in chat_reads) ─
ALTER TABLE public.report_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can track reads" ON public.report_reads;
DROP POLICY IF EXISTS "Reads can read all" ON public.report_reads;
DROP POLICY IF EXISTS "Users can update own reads" ON public.report_reads;
DROP POLICY IF EXISTS "report_reads_own" ON public.report_reads;

CREATE POLICY "report_reads_own" ON public.report_reads
  FOR ALL TO authenticated
  USING (user_id = public.get_my_user_id())
  WITH CHECK (user_id = public.get_my_user_id());

COMMIT;
