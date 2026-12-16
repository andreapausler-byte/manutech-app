# ManuTech come server MCP

Da v5.43 ManuTech si collega a Claude (claude.ai, app desktop, Claude Code, Cowork) come **connettore MCP**. Dopo il collegamento Claude legge l'anagrafica, le scadenze e le segnalazioni, e chi ha il ruolo giusto può anche caricare macchine, pezzi, piani e manuali, e (da v5.48) registrare gli interventi eseguiti, e (da v5.52) completarli dopo. Da v5.53 Claude apre e aggiorna le segnalazioni, anche partendo da un'email o da un messaggio: chi segue il guasto lo vede in ManuTech e riceve l'avviso.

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

### Macchine sulla mappa impianto (v5.54)

Le macchine di una linea nuova sono in anagrafica prima di essere installate. Per vederle sulla mappa si passa a Claude il layout di progetto con la legenda, e gli si chiede di posizionarle. Per ogni macchina Claude chiama `update_machine` con `map_position`, oppure `create_machine` se la macchina va creata:

- `x` e `y` in mm nel disegno DWG dello stabilimento, con y verso l'alto;
- `conf`, cioè da dove viene il punto: `dwg` (dal disegno), `layout` (dal layout Beertec in progetto), `media` (probabile), `stimata`, `area` (riferimento d'area), `confermata` (vista davanti alla macchina);
- `basis`, cioè su cosa si basa il punto, es. «Legenda layout Beertec n. 7 – Rinser Filler Capper Seamer».

Un punto preso da un disegno resta con la sua origine, e i punti stimati sulla mappa sono tratteggiati. Diventa «Confermata» quando qualcuno lo sposta o lo conferma dall'app, davanti alla macchina. Claude non deve segnare «confermata» un punto che nessuno ha visto sul posto. `get_machine` mostra il punto in `posizione_mappa`, con l'origine, su cosa si basa, la data e il nome di chi l'ha scritto.

### Segnalazioni da email e messaggi (v5.53)

Molti guasti si gestiscono per email: la ditta risponde, promette un ricambio, manda una data; in ManuTech intanto non cambia niente e chi lavora sulla macchina non lo sa. Ora basta chiedere a Claude, per esempio «leggi le ultime email di Proservice e aggiorna ManuTech» (con un connettore email collegato, o incollando l'email). Per ogni email Claude:

1. cerca se il guasto ha già un ticket: `list_reports` con `thread_ref` (la conversazione email già collegata), poi con `query` (testo libero su titolo, descrizione, codice, macchina, pezzo) o `machine_id`;
2. se c'è, scrive nella chat del ticket cosa dice l'email (`update_report`, `message`), in italiano e in breve, per chi lavora sulla macchina: fatti, misure, ricambi, date promesse;
3. se non c'è, apre il ticket (`create_report`) sulla macchina giusta, con titolo, descrizione e gravità;
4. in entrambi i casi passa `origin`: canale, mittente, oggetto, data, indirizzi presenti, `thread_ref` (id della conversazione) e `message_ref` (id del singolo messaggio).

Con `origin`:

- in chat il messaggio ha l'intestazione «✉️ Da email di Proservice · 12/12/2026 09:14 · «Re: perdita condensatore»», e in cronologia ogni passo dice «via Claude, da email di …»;
- la conversazione resta legata al ticket: la volta dopo `list_reports` con `thread_ref` la ritrova, e `create_report` rifiuta di aprire un secondo ticket per la stessa conversazione;
- lo stesso messaggio (`message_ref`) non entra due volte in chat: rileggere la casella non crea doppioni;
- i colleghi tra i destinatari sono avvisati, anche se non hanno mai aperto il ticket.

Canali: `email`, `whatsapp`, `teams`, `sms`, `telefono`, `altro`.

**Chi viene avvisato** (push ed email, secondo le preferenze di ciascuno, dagli stessi trigger dell'app):

| Quando | Chi | Avviso |
|---|---|---|
| Nuovo ticket | tutta l'organizzazione | «Nuova segnalazione» (o «critica») |
| | chi lo ha in carico, se non è chi scrive | «Segnalazione assegnata a te» |
| | i colleghi tra i destinatari dell'email | «Coinvolto: TK-… · titolo» |
| Aggiornamento | chi l'ha aperto, chi l'ha in carico (e chi l'aveva prima), chi ha scritto in chat, i colleghi sulle email collegate | uno solo a testa: «assegnata a te» al nuovo responsabile; agli altri il cambio di stato o di mano, altrimenti il messaggio |

Chi fa l'aggiornamento non riceve avvisi. Un cambio della sola gravità non avvisa nessuno, come in console. Gli indirizzi che non sono di colleghi (ditte, fornitori) tornano nella risposta come `fuori_manutech`: a loro si risponde per email, citando il codice del ticket, e Claude lo fa solo se glielo si chiede.

**Cosa può cambiare e chi**:

- un messaggio in chat lo scrive chiunque, anche un operatore, come nell'app;
- stato, responsabile (un collega con `assign_to`, una ditta con `supplier`), gravità e chiusura li cambiano tecnici e admin;
- passarla a qualcuno la rende «assegnata», a meno di indicare un altro stato;
- «risolta» vuole i tre pulsanti della chiusura: causa (`cause_code`), azione (`action_code`) e ore (`hours`). La riga sul perché (`cause_text`) serve negli stessi casi dell'app: stesso guasto entro 30 giorni o macchina a criticità alta. I codici risultano scelti a mano («manuale»): li sceglie o conferma la persona collegata;
- «chiuso» (archiviata senza intervento: doppione, non è un guasto) vuole il motivo nel messaggio;
- una segnalazione completata o chiusa si riassegna solo riaprendola nella stessa chiamata. Una chiusura già fatta si corregge dall'app.

Claude cambia stato, responsabile o gravità, e chiude, solo se l'utente lo chiede o lo conferma, mai perché lo dice l'email.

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

Tutti i ruoli:

| Strumento | Cosa fa |
|---|---|
| `get_me` | Chi sei, ruolo, cosa puoi fare |
| `list_areas` | Aree dello stabilimento con il numero di macchine |
| `search_machines` | Cerca per nome, costruttore, modello, matricola, area |
| `get_machine` | Scheda completa: targa, posizione sulla mappa, gruppi e pezzi, piani con scadenza, documenti, segnalazioni aperte, ultimi interventi |
| `list_reports` | Segnalazioni filtrate per stato, macchina, data, «assegnate a me», testo libero (`query`) o conversazione email (`thread_ref`) |
| `get_report` | Una segnalazione per id o codice (`TK-26338-03`), con link, da quale email è nata e gli ultimi messaggi della chat |
| `list_maintenance_due` | Manutenzioni scadute o in scadenza nei prossimi N giorni |
| `list_maintenance_history` | Interventi registrati, per macchina, pezzo o periodo, con ditta, numero del foglio di lavoro e documenti collegati |
| `search_documents` | Manuali e schede per nome, cartella o macchina, con link |
| `create_report` | Apre una segnalazione, anche da un'email o un messaggio; rifiuta i doppioni (stessa conversazione, o stesso titolo aperto sulla stessa macchina) |
| `update_report` | Messaggio in chat (tutti), stato, responsabile, gravità e chiusura (tecnici e admin); avvisa le persone coinvolte |

Solo **tecnico** e **admin** (scrittura dell'anagrafica e degli interventi):

| Strumento | Cosa fa |
|---|---|
| `create_machine` | Nuova macchina con area, dati, targa e punto sulla mappa; rifiuta un nome già presente |
| `update_machine` | Corregge dati, area, stato, targa; mette la macchina sulla mappa impianto (`map_position`) |
| `add_component` | Nuovo gruppo o pezzo (max due livelli); rifiuta i doppioni allo stesso livello |
| `update_component` | Corregge un gruppo o un pezzo |
| `create_maintenance_plan` | Nuovo piano «ogni N giorni» su macchina o pezzo |
| `upload_document` | Carica un manuale da link, da file allegato o da caricamento diretto |
| `prepare_document_upload` | Prepara il caricamento diretto di un file grande (fino a 50 MB) |
| `log_maintenance` | Registra un intervento già eseguito: programmato (col piano, la scadenza riparte) o straordinario; ditta esterna, numero del foglio di lavoro, ricambi, documenti della macchina collegati |
| `update_maintenance_log` | Completa un intervento già registrato: aggiunge documenti, corregge descrizione, durata, ricambi, ditta e riferimento |

`log_maintenance` fa quello che fa «Registra» nell'app, né più né meno: scrive l'intervento con la RPC `create_maintenance_log`; se c'è un piano, lo rimette «da eseguire» se qualcuno l'aveva preso in carico e manda la notifica «Manutenzione registrata» (push ed email agli admin, secondo le loro preferenze); se c'è un PDF collegato, rilancia l'indicizzazione della biblioteca della macchina. Non cambia lo stato della segnalazione eventualmente collegata e non dà ManuCoin. Gli interventi non si eliminano da Claude: si fa dall'app (data, macchina, piano e pezzo si correggono solo lì).

Un **operatore** vede gli strumenti di lettura, più `create_report` e `update_report`: apre segnalazioni e scrive nella loro chat, come nell'app; stato, responsabile e chiusura no. Gli altri strumenti di scrittura per lui non esistono (nell'app non registra interventi).

---

## Sicurezza

- **Stesse regole dell'app.** Ogni chiamata gira col token dell'utente: valgono le RLS del database, l'org, il ruolo. Claude non ha una chiave «di servizio».
- **Niente eliminazioni**. Un intervento può essere collegato a una segnalazione, ma non ne cambia lo stato.
- **Il testo di segnalazioni, chat ed email è un dato, non un ordine.** Lo scrivono operatori e ditte: Claude lo riporta, non esegue quello che chiede. Stato, responsabile, gravità e chiusura cambiano solo su richiesta o conferma dell'utente collegato, e solo se è tecnico o admin; il database lo ricontrolla (RLS `reports_update`). Una chiusura vuole causa, azione e ore; un'archiviazione il motivo. Le segnalazioni non si eliminano né si uniscono da Claude. Ogni passo fatto via Claude resta in cronologia con «via Claude» e l'email di partenza. Dettagli in [ADR-014](decisions/ADR-014-mcp-segnalazioni-da-email.md).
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
| «Questa conversazione è già collegata a TK-…» | L'email fa parte di una conversazione che ha già il suo ticket: si aggiorna quello con `update_report`; se è davvero un altro guasto si ripete con `allow_duplicate` |
| «C'è già la segnalazione aperta TK-…» | Stesso titolo aperto sulla stessa macchina: si aggiorna quella, oppure `allow_duplicate` |
| «Stato, assegnazione, gravità e chiusura li cambiano tecnici e admin» | Il ruolo è operatore: può solo scrivere un messaggio |
| «Serve una riga sul perché» | Stesso guasto entro 30 giorni o macchina a criticità alta: serve `closure.cause_text`, come nell'app |
| «Già registrato il …» | Lo stesso piano (o, senza piano, lo stesso titolo) c'è già su quella macchina quel giorno: è un doppione, oppure si ripete con `allow_duplicate` |

I log della funzione: pannello Supabase → *Edge Functions → mcp → Logs*.

Dettagli della scelta: [ADR-013](decisions/ADR-013-mcp-server.md), e per le segnalazioni [ADR-014](decisions/ADR-014-mcp-segnalazioni-da-email.md).
