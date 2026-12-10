# Migration 075 — Policy chiuse su segnalazioni, chat, attività e notifiche

> **Cosa fa**: toglie quattro policy create a mano sul database, fuori dalle migration:
> - `allow_all_reports`, `allow_all_comments`, `allow_all_activities`, `allow_all_notifications`;
> - le tre policy aperte di `report_reads`.
>
> Al loro posto mette le regole per organizzazione che `schema.sql` prevedeva già. Ognuno vede e scrive solo nella propria organizzazione.
>
> **Nessun dato toccato. L'app non cambia.**
>
> **Tempo stimato**: 1 minuto.
>
> **Rischio**: basso, ed è più rischioso aspettare. Per chi lavora in Birra Amarcord non cambia niente: le regole nuove permettono esattamente quello che l'app già fa. Se qualcosa si blocca, il rollback rimette tutto com'era in un minuto.

---

## Perché è urgente

Le quattro policy dicevano `USING (true) WITH CHECK (true)` per qualsiasi utente autenticato. «Autenticato» qui non vuol dire «di Birra Amarcord»: vuol dire **chiunque abbia un account del progetto**. E un account lo può creare chiunque, dalla pagina di registrazione dell'app («crea una nuova organizzazione»). Anzi, oggi quell'account diventa da solo admin di Birra Amarcord: lo chiude la 077 (`MIGRATION-077.md`), che va eseguita prima di questa.

Con un account così, chiamando l'API di Supabase direttamente (la chiave pubblica è dentro l'app), si potevano:

- **leggere** tutte le segnalazioni, le chat, lo storico e le notifiche;
- **modificarle** e **cancellarle**.

Poi c'è un secondo problema. Le policy si sommano: ne basta una che dice sì. Così `allow_all_reports` annullava anche `reports_delete`, che riserva la cancellazione agli admin, e un operatore poteva cancellare una segnalazione.

Oggi esiste già **un account senza profilo**: creato il 3/3/2026 con un indirizzo gmail, entrato una volta sola. Non ha un'organizzazione, ma con le policy aperte vedeva tutto.

La 071 aveva già chiuso lo stesso buco sulle macchine (`allow_all_machines`).

---

## Le regole dopo la 075

| Tabella | Vedere | Scrivere | Modificare | Cancellare |
|---|---|---|---|---|
| Segnalazioni | tutta l'org | tutta l'org | tecnici e admin; l'operatore solo le sue | solo admin |
| Chat | tutta l'org | tutta l'org | il proprio messaggio, o l'admin (invariato) | il proprio, o l'admin (invariato) |
| Storico attività | tutta l'org | tutta l'org | nessuno | nessuno |
| Notifiche | le proprie e quelle a tutti | nella propria org | segnare lette le proprie e quelle a tutti | nessuno |
| `report_reads` | le proprie | le proprie | le proprie | le proprie |

Questo non cambia:

- Correggere e cancellare un messaggio, unire due ticket, i ricambi, le scadenze, i ManuCoin e le push passano da funzioni `SECURITY DEFINER`, che fanno i loro controlli e non dipendono da queste policy.
- `guest-chat` (i fornitori senza login), il riepilogo settimanale e la reindicizzazione dei documenti usano la chiave di servizio.
- Il server MCP e l'assistente usano il token dell'utente: per loro valgono le regole della tabella, cioè le stesse dell'app.
- Il numero TK si calcola come prima.
- `report_reads` non la usa più nessuno (0 righe; le letture della chat sono in `chat_reads`). Resta chiusa sulle proprie righe.

---

## 1. Esegui la migration

1. Apri `supabase/migrations/075_close_open_rls.sql` dal repo e copia tutto.
2. Supabase → **SQL Editor** → **New query** → incolla → **Run**.

Risultato atteso: `Success. No rows returned`. Gli avvisi «policy … does not exist, skipping» sono normali.

**Quando**: subito, nell'ordine **077 → 075 → 076**. Non dipende dal merge della PR né dalla 074: l'app non cambia.

---

## 2. Verifica

```sql
-- Nessuna policy aperta rimasta su queste tabelle (0 righe)
SELECT tablename, policyname FROM pg_policies
 WHERE schemaname = 'public'
   AND tablename IN ('reports', 'comments', 'activities', 'notifications', 'report_reads')
   AND (qual = 'true' OR with_check = 'true');

-- Le policy nuove (14 righe)
SELECT tablename, policyname, cmd FROM pg_policies
 WHERE schemaname = 'public'
   AND tablename IN ('reports', 'comments', 'activities', 'notifications', 'report_reads')
 ORDER BY 1, 3;
```

Poi in app, con un utente per ruolo:

1. **Operatore**: apri una segnalazione rapida e scrivi in chat.
2. **Tecnico**: prendi in carico una segnalazione, aggiungi una foto, chiudila.
3. **Admin**: apri la campanella e segna tutto come letto. Poi apri una segnalazione di prova e cancellala.

---

## 3. Da fare a mano, dopo

- **Cancella l'account senza profilo**: Supabase → **Authentication** → **Users**. È quello creato il 3/3/2026, che non compare fra gli utenti dell'app. Dopo la 075 non vede più niente, ma non serve a nessuno.
- **I file** (bucket `attachments`) li chiude la 076 (`MIGRATION-076.md`).
- **Regole più strette, se servono**: oggi chiunque nell'org può scrivere un messaggio o una voce di storico a nome di un altro (`user_id` non è controllato). L'app scrive sempre il proprio, ma una regola lo può pretendere. Va fatto con calma, perché la coda offline del vocale scrive dopo, magari con un altro utente collegato.

---

## Rollback

`supabase/migrations/075_close_open_rls_down.sql` rimette le policy aperte com'erano il 10/12/2026. **Riapre il buco**: serve solo se l'app si blocca, il tempo di capire quale regola manca e correggerla con una migration nuova.

Provata su Postgres 16 locale. Lo stato di partenza ha le stesse 10 policy del database, e conferma i buchi: l'account senza profilo vede 3 segnalazioni su 3 e 4 notifiche su 4, l'operatore cancella una segnalazione.

Dopo la 075, 49 casi su 49 sono come previsto:
- **account senza profilo**: non vede niente, non apre segnalazioni, non scrive in chat, non modifica e non cancella;
- **operatore**:
  - apre una segnalazione, e il numero TK si calcola giusto;
  - modifica la sua ma non quella di un collega, e non la sposta in un'altra org;
  - non cancella;
  - scrive in chat, corregge il suo messaggio ma non quello del tecnico;
  - aggiunge allo storico ma non lo modifica né lo cancella;
  - vede e segna lette solo le sue notifiche e quelle a tutti, e ne manda ai colleghi ma non ad altre org;
- **tecnico**: modifica le segnalazioni degli operatori ma non cancella;
- **admin**: cancella nella sua org e non in un'altra, corregge i messaggi altrui;
- **admin di un'altra org**: vede solo le sue cose.

Rieseguita due volte di fila senza errori. Rollback (tornano le 10 policy di prima e i buchi) e riapplicazione (di nuovo 49 su 49).
