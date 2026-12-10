-- Rollback 076 — rimette le policy dello storage com'erano il 10/12/2026.
--
-- ATTENZIONE: riapre il buco. Qualsiasi account torna a poter cancellare
-- tutti i file, e chiunque con la chiave pubblica dell'app torna a poter
-- elencare il bucket. Da usare solo se un caricamento si blocca, il tempo
-- di capire perché.

BEGIN;

DROP POLICY IF EXISTS "attachments_insert_members" ON storage.objects;
DROP POLICY IF EXISTS "attachments_select_members" ON storage.objects;
DROP POLICY IF EXISTS "auth_upload" ON storage.objects;
DROP POLICY IF EXISTS "auth_delete" ON storage.objects;
DROP POLICY IF EXISTS "public_read" ON storage.objects;

CREATE POLICY "auth_upload" ON storage.objects
  FOR INSERT TO public
  WITH CHECK (bucket_id = 'attachments' AND (SELECT auth.role()) = 'authenticated');

CREATE POLICY "auth_delete" ON storage.objects
  FOR DELETE TO public
  USING (bucket_id = 'attachments' AND (SELECT auth.role()) = 'authenticated');

CREATE POLICY "public_read" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'attachments');

COMMIT;
