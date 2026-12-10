-- ╔══════════════════════════════════════════════════════════════╗
-- ║  Migration 076 — File (bucket attachments): solo chi è di    ║
-- ║  un'organizzazione carica; nessuno cancella o elenca dall'API ║
-- ║                                                                ║
-- ║  Foto, PDF, fatture, note vocali, documenti delle macchine     ║
-- ║  stanno tutti nel bucket pubblico `attachments`. C'erano tre   ║
-- ║  policy create a mano, fuori dalle migration:                  ║
-- ║    auth_upload  INSERT — qualsiasi account autenticato         ║
-- ║    auth_delete  DELETE — qualsiasi account autenticato         ║
-- ║    public_read  SELECT — chiunque, anche senza account         ║
-- ║                                                                ║
-- ║  Quindi: un account qualunque, anche senza profilo e senza     ║
-- ║  organizzazione, poteva cancellare tutti i file; con la sola   ║
-- ║  chiave pubblica dell'app (è nel codice del sito) chiunque     ║
-- ║  poteva ELENCARE il bucket e scaricare tutto, fatture comprese.║
-- ║                                                                ║
-- ║  Dopo la 076:                                                  ║
-- ║    caricare   chi ha un profilo attivo in un'organizzazione    ║
-- ║               (get_my_org_id() non nullo)                      ║
-- ║    elencare   chi ha un profilo attivo (l'app non lo fa mai)   ║
-- ║    cancellare nessuno dall'API: l'app non cancella mai file;   ║
-- ║               resta il pannello Supabase o la chiave di        ║
-- ║               servizio                                         ║
-- ║                                                                ║
-- ║  Cosa NON cambia: i link dei file. Il bucket resta pubblico,   ║
-- ║  e un link /object/public/attachments/... si apre senza        ║
-- ║  passare dalle policy: foto nelle chat, nelle email, nella     ║
-- ║  chat ospite, PDF letti da ingest-knowledge, tutto come prima. ║
-- ║  Decidere se le fatture vanno in un bucket privato è un'altra  ║
-- ║  cosa (Current focus, «documenti in chiusura»).                ║
-- ║                                                                ║
-- ║  I percorsi dei file non contengono l'organizzazione, quindi   ║
-- ║  la regola guarda chi carica, non dove: con una seconda org    ║
-- ║  servirà un prefisso per org. Oggi l'org è una.                ║
-- ║                                                                ║
-- ║  Caricamenti: l'app usa upload con upsert su percorsi sempre   ║
-- ║  nuovi (ci basta INSERT), il server MCP createSignedUploadUrl  ║
-- ║  con il token dell'utente (INSERT). guest-chat usa la chiave   ║
-- ║  di servizio.                                                  ║
-- ║                                                                ║
-- ║  Nessun file toccato. Rieseguibile.                            ║
-- ║  Rollback: 076_close_attachments_storage_down.sql              ║
-- ╚══════════════════════════════════════════════════════════════╝

BEGIN;

DROP POLICY IF EXISTS "auth_upload" ON storage.objects;
DROP POLICY IF EXISTS "auth_delete" ON storage.objects;
DROP POLICY IF EXISTS "public_read" ON storage.objects;
DROP POLICY IF EXISTS "attachments_insert_members" ON storage.objects;
DROP POLICY IF EXISTS "attachments_select_members" ON storage.objects;

CREATE POLICY "attachments_insert_members" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'attachments' AND public.get_my_org_id() IS NOT NULL);

CREATE POLICY "attachments_select_members" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'attachments' AND public.get_my_org_id() IS NOT NULL);

-- Nessuna policy DELETE e nessuna UPDATE: dall'API non si cancella né si
-- sovrascrive (com'era già per UPDATE).

COMMIT;
