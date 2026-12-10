# Migration 077 — Si entra solo su invito

> **Cosa fa**: chiude la porta d'ingresso. Oggi a ogni nuovo account Supabase nasce da solo un profilo attivo, con ruolo e organizzazione scelti da chi si iscrive. Dopo la 077 il profilo lo crea solo l'admin, con l'invito.
>
> **Nessun dato toccato. Per chi lavora oggi non cambia niente**: i 19 profili con login sono tutti attivi e già agganciati.
>
> **Tempo stimato**: 1 minuto.
>
> **Rischio**: basso. Cambia solo per chi arriva da adesso in poi.

---

## Perché è urgente

Sul database gira ancora la `handle_new_user` della 031. Le migration 032-035 (organizzazioni) non sono mai state eseguite. A ogni nuovo account crea un profilo **attivo** e prende ruolo e organizzazione dai dati che manda il telefono o il browser:

- ruolo: quello dei metadati, se manca `operatore`;
- organizzazione: quella dei metadati, se manca `default`, cioè Birra Amarcord.

Quindi, prima della 077:

1. **Chiunque diventava admin di Birra Amarcord.** Il bottone «Crea una nuova organizzazione» della pagina di login manda `role: 'admin'` e nessuna organizzazione. Il trigger dà un profilo admin attivo in `default`. Nessuno l'ha ancora fatto: nessun account ha i dati di quel modulo.
2. **Si prendeva il posto di un fornitore.** Ci sono 20 profili attivi che non hanno mai fatto login: i 14 fornitori e i 6 tecnici di marzo. Chi si iscrive con una di quelle email riceve quel profilo, già attivo. Lo agganciavano sia il trigger sia `resolve_my_profile` al login.
3. **Un account senza profilo se ne creava uno** da operatore, nell'organizzazione che voleva (`users_insert_admin_or_self`).
4. **Un utente disabilitato vedeva ancora tutto** dall'API: `get_my_org_id` non guardava lo stato. Solo l'app lo fermava al login.

Le 075 e 076 chiudono segnalazioni, chat e file a chi non è dell'organizzazione. Senza la 077, però, per diventarne parte bastava iscriversi.

---

## Cosa cambia

| | Prima | Dopo la 077 |
|---|---|---|
| Nuovo account Supabase | profilo attivo automatico, ruolo e org dal client | nessun profilo |
| Login con un'email già fra i profili | aggancia il profilo | no: conta solo l'account agganciato |
| Entrare | iscrizione libera, o invito | solo dal link d'invito (`accept_invite` controlla token, scadenza ed email) |
| Invitare un fornitore o un tecnico mai entrato | rifiutato («utente attivo») | si può |
| Invitare un'email di un'altra org | la spostava | rifiutato |
| Utente disabilitato | vede i dati dall'API | non vede niente |
| Creare o cancellare un profilo | admin, senza controllo dell'org | admin, solo nella sua org |
| Modificare la propria riga | sì, senza cambiare ruolo | sì, senza cambiare ruolo, org, login o stato |
| Modificare le righe degli altri | admin, senza controllo dell'org | admin, solo nella sua org |

Cosa resta uguale: login, sessione, inviti dalla pagina Utenti, fornitori creati dall'admin, cambio ruolo dall'admin.

Le funzioni `get_my_org_id`, `get_my_role` e `get_my_user_id` ora rispondono solo per i profili attivi. Sono quelle su cui poggiano tutte le policy. Oggi i profili sono tutti attivi (39 su 39), quindi non cambia niente per nessuno.

---

## 1. Esegui la migration

Vanno eseguite tutte e tre, **in quest'ordine**, subito. Non dipendono dal merge della PR né dalla 074.

1. `supabase/migrations/077_invite_only_membership.sql`
2. `supabase/migrations/075_close_open_rls.sql`
3. `supabase/migrations/076_close_attachments_storage.sql`
4. `supabase/migrations/078_reports_view_invoker.sql`: trovata dopo, dal controllo di sicurezza di Supabase (`MIGRATION-078.md`)

Per ciascuna: copia tutto → Supabase → **SQL Editor** → **New query** → incolla → **Run**. Risultato atteso: `Success. No rows returned`. Gli avvisi «… does not exist, skipping» sono normali.

---

## 2. Verifica

```sql
-- handle_new_user non crea più profili (true)
SELECT prosrc NOT LIKE '%INSERT INTO%' AS niente_profilo_automatico
  FROM pg_proc WHERE proname = 'handle_new_user';

-- resolve_my_profile non aggancia più per email (true)
SELECT prosrc NOT LIKE '%lower(email)%' AS niente_aggancio_per_email
  FROM pg_proc WHERE proname = 'resolve_my_profile';

-- Policy su users: 4 righe, senza users_insert_admin_or_self
SELECT policyname, cmd FROM pg_policies
 WHERE schemaname = 'public' AND tablename = 'users' ORDER BY 2;
```

Poi in app:

1. **Tutti**: chi è già dentro continua a lavorare. Prova un login da zero sul telefono di un tecnico.
2. **Admin**: Utenti → invita un indirizzo di prova come operatore. Apri il link da una finestra anonima, scegli la password ed entra. Poi disabilita l'utente di prova.
3. **Pagina di login**: «Crea una nuova organizzazione» ora risponde «Account non autorizzato. Richiedi un invito all'amministratore.».

---

## 3. Da fare a mano, dopo

- **Supabase → Authentication → Users**: cancella l'account del 3/3/2026 che non ha un profilo. Non compare fra gli utenti dell'app.
- **Supabase → Authentication → Sign In / Providers**: guarda se «Confirm email» è attivo.
  - Se è attivo, chi accetta un invito riceve la mail di conferma e poi non riesce a entrare: l'app chiama `accept_invite` solo quando ottiene subito una sessione. Era bloccato anche prima, con un altro messaggio («Account in attesa di attivazione»). Si sistema nell'app: dopo la conferma il link d'invito deve fare il login e poi `accept_invite`.
  - Se è spento, l'invito funziona in un passo solo, come oggi.
- **Gli 8 admin**: Utenti → filtro Admin. Sei non sono nati da un invito. Controlla che siano tutte persone che devono esserlo.
- **«Crea una nuova organizzazione»**: il bottone resta ma porta a un messaggio d'errore, e ogni tentativo lascia in Authentication un account senza profilo. Si può nascondere finché non c'è un secondo cliente.

---

## Da sapere

- **`signup-org`**: è una edge function già pubblicata. Crea organizzazione e admin con la chiave di servizio, quindi passa sopra a queste regole. Oggi si ferma al primo passo, perché `check_slug_available` e la tabella `organizations` (032-035) non esistono. Se un giorno si eseguono le 032-035, quella porta si riapre, con l'approvazione delle org della 035. Va deciso allora.
- **Funzioni che non guardano lo stato**: alcune RPC (ManuCoin, interventi, piani, ricambi, commenti) cercano l'utente con `auth_id = auth.uid()` senza guardare se è attivo. Oggi nessuno è disabilitato. Quando servirà davvero disabilitare qualcuno, conviene fargli usare `get_my_user_id()`, oppure cancellarlo da Authentication.
- **Messaggi a nome di un altro**: chiunque nell'organizzazione può scrivere una voce di chat o di storico con un `user_id` diverso dal suo (vedi la 075). Resta un passo a parte.

---

## Rollback

`supabase/migrations/077_invite_only_membership_down.sql` rimette le funzioni e le policy su `users` com'erano il 10/12/2026. **Riapre la porta**: serve solo se si blocca il login, il tempo di capire cosa manca.

---

## Come è stata provata

Su Postgres 16 locale, con le stesse funzioni, gli stessi trigger e le stesse policy del database del 10/12.

**Prima** (lo stato di oggi), i buchi ci sono:
- l'iscrizione da «Crea una nuova organizzazione» dà un profilo `admin` attivo in `default`;
- l'iscrizione con l'email di un fornitore aggancia il suo profilo;
- un account senza profilo si crea da solo un operatore;
- senza account si elenca il bucket dei file; con un account qualunque si cancellano tutti i file.

**Dopo** 077 + 075 + 076, 45 casi su 45 sono come previsto:
- **tecnico già attivo**:
  - entra e vede le segnalazioni e i file;
  - carica un file ma non ne cancella;
  - cambia il proprio nome;
  - non si fa admin, non cambia org, non tocca i colleghi, non crea utenti;
- **admin**:
  - cambia ruolo e disabilita nella sua org;
  - crea un fornitore nella sua org e non in un'altra;
  - non modifica né cancella utenti di un'altra org;
  - non cancella file;
- **«Crea una nuova organizzazione»**:
  - nessun profilo, login rifiutato;
  - 0 segnalazioni visibili;
  - non si crea un profilo;
  - non carica, non cancella, non elenca i file;
- **email di un fornitore**: il profilo resta libero e il login è rifiutato;
- **invito**:
  - l'admin invita; prima di accettare non si vede niente;
  - con un token sbagliato l'invito è rifiutato; con quello giusto l'utente è attivo;
  - il ruolo è quello dell'invito, non quello che manda il client;
  - l'utente vede le segnalazioni;
- **inviti particolari**:
  - si può invitare un tecnico di marzo mai entrato;
  - un utente già attivo con login, no;
  - un'email di un'altra org, no;
  - il tecnico non invita;
- **disabilitato**: login rifiutato, 0 segnalazioni, non si riattiva da solo;
- **senza account**: 0 file elencati, nessun caricamento.

Rieseguite due volte di fila senza errori. Rollback di 077 e 076: funzioni e policy tornano identiche al database (a meno di spazi e commenti). Poi riapplicate: di nuovo 45 su 45.
