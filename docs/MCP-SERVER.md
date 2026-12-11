# ManuTech come server MCP

Da v5.43 ManuTech si collega a Claude (claude.ai, app desktop, Claude Code, Cowork) come **connettore MCP**. Dopo il collegamento Claude legge l'anagrafica, le scadenze e le segnalazioni, e chi ha il ruolo giusto può anche caricare macchine, pezzi, piani e manuali, e (da v5.48) registrare gli interventi eseguiti, e (da v5.52) completarli dopo.

Indirizzo del connettore:

```
https://jjrgrkxcnqltlkcnqyoi.supabase.co/functions/v1/mcp
```

Ognuno si collega col **proprio account ManuTech** e vede e fa via Claude esattamente quello che vede e fa nell'app.

---

## A cosa serve

Il caso per cui è nato: **una linea nuova con molti macchinari** (es. la linea lenta). Invece di creare a mano dal telefono ogni macchina, ogni gruppo, ogni pezzo e ogni manuale, si passano a Claude i documenti del fornitore (offerta, elenco componenti, manuali PDF, link a cartelle) e gli si chiede di caricarli. Claude:

1. cerca se la macchina esiste già, per evitare doppioni;
2. crea la macchina nell'area giusta, con i dati di targa;
3. crea gruppi e pezzi (due livelli: Riempitrice → Valvola);
4. imposta i piani di manutenzione ricavati dal manuale (es. «Ingrassaggio cuscinetti ogni 30 giorni»);
5. carica i manuali nella cartella giusta (istruzioni d'uso, manutenzione, schema elettrico…), anche sotto il singolo pezzo.

Quello che carica un tecnico arriva all'admin in «Dal campo, da rivedere», come se l'avesse fatto dal telefono.

Altri usi in sola lettura: «cosa scade questa settimana?», «che segnalazioni aperte ha la riempitrice?», «quali interventi abbiamo fatto sul pastorizzatore quest'anno?», «dov'è lo schema elettrico del nastro 3?».

### Registrare gli interventi di una ditta esterna (v5.48)

Il caso tipico: la ditta lascia i fogli di lavoro in PDF, uno per attività. Si passano a Claude e gli si chiede di registrarli. Per ogni foglio Claude:

1. trova la macchina e il piano giusto (`get_machine`, `list_maintenance_due`);
2. carica il PDF nella cartella **Ditta Esterna** della macchina (`upload_document`, cartella `intervento_esterno`);
3. registra l'intervento (`log_maintenance`) col piano, la data, la ditta (`contractor_name`, es. «Proservice»), il numero del foglio (`contractor_reference`, es. «FdL 487»), i ricambi usati e il PDF appena caricato (`document_ids`).

La scadenza del piano riparte da quel giorno, come registrando dall'app. Una data senza ora vale mezzogiorno (ora italiana); le date future sono rifiutate; lo stesso piano registrato due volte nello stesso giorno è rifiutato come doppione (si forza con `allow_duplicate`).

### Completare un intervento già registrato (v5.52)

Quando un documento arriva dopo, per esempio la ricevuta della Banca Dati F-GAS, Claude:

1. trova l'intervento (`list_maintenance_history`, o `get_machine` negli ultimi interventi) e ne prende l'`id`;
2. carica il documento nella cartella giusta della stessa macchina (`upload_document`);
3. lo collega all'intervento con `update_maintenance_log` (`log_id`, `add_document_ids`).

Con lo stesso strumento si correggono descrizione, durata, ricambi, ditta e riferimento. I documenti si aggiungono soltanto: quelli già collegati si saltano. Data, macchina, piano, pezzo e titolo restano all'app, perché spostano le scadenze dei piani. Nell'app, sull'intervento, la cronologia mostra il prima → dopo, con il nome di chi ha corretto.

---

## Attivazione (una volta sola, dal pannello Supabase)

Servono tre impostazioni che si cambiano solo dal pannello di Supabase. Finché non ci sono, la funzione è pubblicata ma nessuno riesce a collegarsi: **non cambia niente per l'app**.

### 1. Chiave di firma asimmetrica

*Project Settings → JWT Keys* (o *Authentication → Signing Keys*).

- Se in cima c'è già una chiave **ECC (P-256)** o **RSA** come *Current key*, è tutto a posto.
- Se c'è solo il **Legacy JWT secret** (HS256): crea una chiave **ECC (P-256)** in *Standby*, poi **Rotate keys**. La chiave legacy passa a *Previously used*: le sessioni aperte restano valide e l'app continua a funzionare.
- **Non revocare la chiave legacy**: l'app e le altre funzioni usano ancora la chiave `anon` legacy, che è firmata con quella.

Perché serve: il server MCP verifica i token con la chiave pubblica del progetto (JWKS). Un token firmato col vecchio segreto condiviso non si può verificare così e viene rifiutato con 401.

### 2. Server OAuth

*Authentication → OAuth Server*:

- **Enable OAuth server**: attivo;
- **Authorization path**: `/oauth/consent`;
- **Dynamic client registration**: attivo (claude.ai e Claude Code si registrano da soli, senza client id da copiare a mano).

### 3. Site URL

*Authentication → URL Configuration → Site URL*: deve essere l'indirizzo dell'app in produzione (quello che si apre tutti i giorni), **non** `localhost`. Il pannello di consenso è la pagina `{Site URL}/oauth/consent`.

### Pubblicazione della funzione

Automatica: al merge su `master` il workflow *Deploy Supabase Edge Functions* pubblica `mcp` insieme alle altre. `verify_jwt = false` sta in `supabase/config.toml` (la richiesta di scoperta arriva senza token: il token lo controlla la funzione stessa).

---

## Collegarsi

### claude.ai e app desktop

*Impostazioni → Connettori → Aggiungi connettore personalizzato*:

- Nome: `ManuTech`
- URL: `https://jjrgrkxcnqltlkcnqyoi.supabase.co/functions/v1/mcp`

Premi **Connetti**: si apre ManuTech. Se non sei già dentro, entri con email e password; poi compare «Collegare Claude a ManuTech?» con quello che potrà fare. **Consenti** e torni a Claude.

Su un piano Team o Enterprise il connettore lo aggiunge prima un amministratore dell'organizzazione Claude; poi ognuno preme Connetti col proprio account ManuTech.

### Claude Code

```bash
claude mcp add --transport http manutech https://jjrgrkxcnqltlkcnqyoi.supabase.co/functions/v1/mcp
```

Poi dentro Claude Code: `/mcp` → `manutech` → *Authenticate*. Si apre il browser con lo stesso pannello di consenso.

---

## Cosa può fare Claude

Tutti i ruoli (lettura):

| Strumento | Cosa fa |
|---|---|
| `get_me` | Chi sei, ruolo, cosa puoi fare |
| `list_areas` | Aree dello stabilimento con il numero di macchine |
| `search_machines` | Cerca per nome, costruttore, modello, matricola, area |
| `get_machine` | Scheda completa: targa, gruppi e pezzi, piani con scadenza, documenti, segnalazioni aperte, ultimi interventi |
| `list_reports` | Segnalazioni filtrate per stato, macchina, data, «assegnate a me» |
| `get_report` | Una segnalazione per id o codice (`TK-26338-03`) |
| `list_maintenance_due` | Manutenzioni scadute o in scadenza nei prossimi N giorni |
| `list_maintenance_history` | Interventi registrati, per macchina, pezzo o periodo, con ditta, numero del foglio di lavoro e documenti collegati |
| `search_documents` | Manuali e schede per nome, cartella o macchina, con link |

Solo **tecnico** e **admin** (scrittura dell'anagrafica e degli interventi):

| Strumento | Cosa fa |
|---|---|
| `create_machine` | Nuova macchina con area, dati e targa; rifiuta un nome già presente |
| `update_machine` | Corregge dati, area, stato, targa |
| `add_component` | Nuovo gruppo o pezzo (max due livelli); rifiuta i doppioni allo stesso livello |
| `update_component` | Corregge un gruppo o un pezzo |
| `create_maintenance_plan` | Nuovo piano «ogni N giorni» su macchina o pezzo |
| `upload_document` | Carica un manuale da link, da file allegato o da caricamento diretto |
| `prepare_document_upload` | Prepara il caricamento diretto di un file grande (fino a 50 MB) |
| `log_maintenance` | Registra un intervento già eseguito: programmato (col piano, la scadenza riparte) o straordinario; ditta esterna, numero del foglio di lavoro, ricambi, documenti della macchina collegati |

`log_maintenance` fa quello che fa «Registra» nell'app, né più né meno: scrive l'intervento con la RPC `create_maintenance_log`; se c'è un piano, lo rimette «da eseguire» se qualcuno l'aveva preso in carico e manda la notifica «Manutenzione registrata» (push ed email agli admin, secondo le loro preferenze); se c'è un PDF collegato, rilancia l'indicizzazione della biblioteca della macchina. Non cambia lo stato della segnalazione eventualmente collegata e non dà ManuCoin. Gli interventi non si correggono né si eliminano da Claude: si fa dall'app.

Un **operatore** vede solo i nove strumenti di lettura: quelli di scrittura per lui non esistono (nell'app non registra interventi).

---

## Sicurezza

- **Stesse regole dell'app.** Ogni chiamata gira col token dell'utente: valgono le RLS del database, l'org, il ruolo. Claude non ha una chiave «di servizio».
- **Niente eliminazioni**, e le segnalazioni sono in sola lettura: il loro testo lo scrivono gli operatori, e non deve poter guidare un'azione di Claude. Un intervento può essere collegato a una segnalazione, ma non ne cambia lo stato.
- **Org e autore di un intervento** li scrive il database dal token, mai dai parametri. Piano, pezzo, segnalazione e documenti devono essere della stessa macchina (e quindi della stessa org).
- **Account sospesi o non ancora approvati** vengono rifiutati a ogni chiamata (403), anche se il collegamento era stato fatto prima.
- **Link da scaricare**: solo `https`, niente indirizzi interni o di rete locale, niente pagine web al posto del file, massimo 50 MB.
- **Togliere l'accesso**:
  - a sé stessi: in Claude, *Impostazioni → Connettori → ManuTech → Disconnetti*;
  - a un'altra persona: l'admin la disabilita nella gestione utenti di ManuTech; dalla chiamata successiva Claude riceve 403.

---

## Se qualcosa non va

| Sintomo | Causa probabile |
|---|---|
| Connetti apre una pagina d'errore di Supabase | Server OAuth non attivo, o *Authorization path* diverso da `/oauth/consent` |
| Il consenso si apre su `localhost` | *Site URL* non è l'indirizzo di produzione |
| Collegato, ma ogni strumento dà 401 | Manca la chiave di firma asimmetrica (punto 1) |
| 403 «Profilo ManuTech non trovato» / account disabilitato | L'utente non è approvato o è stato sospeso |
| Claude non vede «Crea macchina» o «Registra intervento» | Il ruolo è operatore |
| «Già registrato il …» | Lo stesso piano (o, senza piano, lo stesso titolo) c'è già su quella macchina quel giorno: è un doppione, oppure si ripete con `allow_duplicate` |

I log della funzione: pannello Supabase → *Edge Functions → mcp → Logs*.

Dettagli della scelta: [ADR-013](decisions/ADR-013-mcp-server.md).
