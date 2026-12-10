# Migration 076 — File: solo chi è dell'organizzazione carica, nessuno cancella dall'API

> **Cosa fa**: sostituisce le tre policy aperte del bucket `attachments`, create a mano fuori dalle migration:
> - `auth_upload`;
> - `auth_delete`;
> - `public_read`.
>
> **Nessun file toccato. I link dei file restano uguali.**
>
> **Tempo stimato**: 1 minuto.
>
> **Rischio**: basso. L'app carica file ma non ne cancella mai, e non elenca mai il bucket.

---

## Perché è urgente

Nel bucket `attachments` ci sono tutti i file:
- foto delle segnalazioni e della chat;
- note vocali;
- PDF delle macchine;
- documenti di chiusura, fatture comprese.

Le policy dicevano:

| Policy | Cosa | Chi |
|---|---|---|
| `auth_upload` | caricare | qualunque account autenticato |
| `auth_delete` | **cancellare** | qualunque account autenticato |
| `public_read` | **elencare** e scaricare dall'API | chiunque, anche senza account |

Quindi:
- un account qualunque, anche senza profilo, poteva **cancellare tutti i file**;
- con la sola chiave pubblica dell'app (sta nel codice del sito), chiunque poteva **elencare il bucket** e scaricare tutto, fatture comprese, senza conoscere i link.

---

## Le regole dopo la 076

| | Chi |
|---|---|
| Caricare | chi ha un profilo attivo in un'organizzazione |
| Elencare dall'API | chi ha un profilo attivo (l'app non lo fa mai) |
| Cancellare, sostituire | nessuno dall'API; resta il pannello di Supabase |
| Aprire un file dal suo link | chiunque abbia il link, come prima |

Il bucket resta **pubblico**: un link `/object/public/attachments/…` si apre senza passare dalle policy. Quindi non cambia niente per:
- le foto in chat e nelle email;
- la chat dei fornitori senza login (`guest-chat`, con la chiave di servizio);
- i PDF letti da `ingest-knowledge`;
- i documenti aperti dal server MCP.

Il server MCP carica con un link firmato chiesto col token dell'utente: per farlo basta il permesso di caricare.

Se le fatture vanno tenute davvero riservate (bucket privato), è un'altra decisione. È in Current focus, «documenti in chiusura».

I percorsi dei file non contengono l'organizzazione. La regola guarda chi carica, non dove. Con una seconda org servirà un prefisso per org nel percorso.

---

## 1. Esegui la migration

Insieme alla 077 e alla 075, nell'ordine **077 → 075 → 076** (vedi `MIGRATION-077.md`).

1. Apri `supabase/migrations/076_close_attachments_storage.sql` dal repo e copia tutto.
2. Supabase → **SQL Editor** → **New query** → incolla → **Run**.

Risultato atteso: `Success. No rows returned`.

---

## 2. Verifica

```sql
-- Le policy del bucket: 2 righe, nessuna DELETE
SELECT policyname, cmd, roles FROM pg_policies
 WHERE schemaname = 'storage' AND tablename = 'objects' ORDER BY 1;
```

Risultato atteso: `attachments_insert_members` (INSERT) e `attachments_select_members` (SELECT), entrambe per `{authenticated}`.

Poi in app:
1. **Tecnico**: aggiungi una foto a una segnalazione e manda una nota vocale.
2. **Admin**: carica un PDF nella scheda di una macchina e allega un documento in chiusura.
3. **Operatore**: apri una segnalazione con foto. La foto si vede.

---

## Rollback

`supabase/migrations/076_close_attachments_storage_down.sql` rimette le tre policy com'erano il 10/12/2026. **Riapre il buco**.

Provata su Postgres 16 locale insieme a 077 e 075: i casi sono nella sezione «Come è stata provata» di `MIGRATION-077.md`. Per i file:
- senza account non si elenca e non si carica niente;
- un account senza profilo non carica, non cancella, non elenca;
- tecnici e admin caricano ed elencano, ma non cancellano.
