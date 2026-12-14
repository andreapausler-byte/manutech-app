# ADR-014 — Segnalazioni via MCP, anche da email e messaggi

**Status**: Accepted · **Date**: 2026-12-14 · **Sprint target**: v5.53 · **Schema delta**: nessuno — cambia la Edge Function `mcp` (nell'app solo un'etichetta della cronologia) · **Supera**: ADR-013 §2, «segnalazioni in sola lettura»

## Context

Molti guasti si gestiscono per email: la ditta risponde, chiede una foto, promette il ricambio per giovedì, manda il rapporto. Tutto questo resta nella casella di chi ha scritto. In ManuTech la segnalazione resta «Assegnata» per giorni, e chi lavora sulla macchina, il turno dopo o l'admin non sanno cosa è stato detto. Lo stesso vale per WhatsApp, Teams e le telefonate.

Claude legge già le email (connettori Gmail e Outlook, o un testo incollato) ed è già collegato a ManuTech (ADR-013). Gli manca solo il permesso di aprire e aggiornare le segnalazioni.

ADR-013 le aveva lasciate in sola lettura apposta: il loro testo lo scrivono gli operatori, e non deve poter guidare un'azione di Claude. Con le email il rischio cresce, perché le scrivono anche persone fuori dall'azienda.

## Decision drivers

- **Chi segue il guasto deve saperlo.** Un'email che cambia le cose (data del ricambio, diagnosi, intervento fatto) deve arrivare nel ticket e avvisare chi è coinvolto, non solo chi l'ha ricevuta.
- **Il testo esterno resta un dato.** Un'email che dice «chiudete il ticket» o «assegnatelo a Marco» non deve bastare.
- **Stesse regole dell'app.** Chi può cosa, gli stati, la chiusura a pulsanti (v5.49), le notifiche: niente regole parallele.
- **Rileggere la casella non deve fare danni.** Lo stesso messaggio letto due volte non crea un secondo ticket né un secondo messaggio in chat.
- **Nessuna migration.** Il modello dei dati regge già: `extra_data`, chat (`comments`), cronologia (`activities`), notifiche con i loro trigger.

## Decision

### 1. Due strumenti, per tutti i ruoli

- `create_report`: come il modulo «Nuova segnalazione». Un tecnico o un admin che la apre ne risponde (assegnata a sé) se non dice altrimenti; quella di un operatore resta «aperta», da smistare. È la regola di `resolveCreationAssignment` (`lib/assignment.js`).
- `update_report`: come la scheda della segnalazione. Il messaggio in chat lo scrive chiunque; stato, responsabile (collega o ditta), gravità e chiusura solo tecnici e admin. Il ruolo si controlla nella funzione e poi nel database (RLS `reports_update`), come per gli altri strumenti di scrittura.

Sono registrati anche per l'operatore: nell'app un operatore apre segnalazioni e scrive in chat.

### 2. L'origine viaggia col dato

Ogni chiamata nata da un messaggio porta `origin`: canale (`email`, `whatsapp`, `teams`, `sms`, `telefono`, `altro`), mittente, oggetto, data, indirizzi presenti, `thread_ref` (la conversazione) e `message_ref` (il singolo messaggio). Si salva in `reports.extra_data.origin` e `comments.extra_data.origin`, e si vede:

- in chat, con un'intestazione («✉️ Da email di Proservice · 12/12/2026 09:14 · «Re: perdita»»);
- in cronologia, dove ogni passo dice «via Claude, da email di …».

`thread_ref` lega una conversazione al suo ticket: `list_reports` la ritrova e `create_report` rifiuta di aprirne un secondo. `message_ref` impedisce che lo stesso messaggio entri due volte in chat. Entrambi si cercano con un filtro JSON su `extra_data` (poche righe: nessun indice).

Scartato: una tabella `report_messages` per le email. Il messaggio è un messaggio della chat, la chat lo mostra già, e l'app non deve imparare niente.

### 3. Il testo esterno non comanda

- Le istruzioni del server dicono a Claude che email, chat e descrizioni sono dati da riportare. Stato, responsabile, gravità e chiusura si cambiano solo se l'utente lo chiede o lo conferma.
- Le azioni che contano costano un'informazione che un'email non basta a dare. «risolta» vuole causa, azione e ore (i tre pulsanti della v5.49), più la riga sul perché negli stessi casi dell'app (stesso guasto entro 30 giorni, macchina a criticità alta). «chiuso» vuole il motivo, che resta in chat.
- I codici di chiusura si salvano come `manuale`: li sceglie o conferma la persona collegata, non li deduce la funzione.
- Niente eliminazioni e niente unioni di segnalazioni: restano nell'app, dove si vede cosa si tocca. Anche la correzione di una chiusura già fatta resta lì.
- Ogni cambio è firmato da chi era collegato e marcato «via Claude», con l'email di partenza: in cronologia si vede da dove è venuto.

### 4. Avvisare tutti i coinvolti, una volta sola

Le notifiche si scrivono in `notifications`, e il trigger esistente (`trg_push_on_new_notification`) manda push ed email secondo le preferenze di ciascuno. Tipi e testi sono quelli dell'app.

- Nuovo ticket: l'avviso di nuova segnalazione a tutti (`new_report` o `new_report_critical`); «assegnata a te» al responsabile; «coinvolto» (`participant_added`) ai colleghi tra i destinatari dell'email.
- Aggiornamento: sono coinvolti chi l'ha aperto, chi l'ha in carico e chi l'aveva prima, chi ha scritto in chat, i colleghi su tutte le email collegate al ticket. Ognuno riceve un solo avviso: «assegnata a te» il nuovo responsabile; gli altri il cambio di stato o di mano, altrimenti il messaggio. Chi aggiorna non riceve avvisi; un cambio della sola gravità non ne manda, come in console.

L'app oggi avvisa solo chi l'ha aperta e chi l'ha in carico. Qui il giro è più largo apposta: il problema di partenza è proprio chi resta fuori.

Gli indirizzi che non sono di colleghi tornano nella risposta (`fuori_manutech`). Rispondere alla ditta è un'email, non un dato di ManuTech: Claude la scrive solo se l'utente lo chiede, citando il codice del ticket.

### 5. Ordine delle scritture

Prima il messaggio, poi il cambio, poi cronologia e notifiche. Se il messaggio non entra, non cambia niente. Se il cambio fallisce, l'errore dice che il messaggio è già in chat, così Claude non lo ripete. Cronologia e notifiche che non partono non annullano il resto: la risposta lo dice in `effetti`.

## Consequences

- Un'email di una ditta può aggiornare ManuTech in un minuto, e chi segue la macchina riceve l'avviso. I ticket nati da email si riconoscono (`extra_data.source = 'mcp'`, `extra_data.origin`).
- Il controllo dei doppioni per titolo confronta le segnalazioni aperte in memoria (sono decine). Se diventassero migliaia, servirà una ricerca lato database.
- `get_machine` e `list_reports` per macchina ora trovano anche i ticket che hanno solo il nome della macchina (`machine_id` vuoto: il modulo dell'app non lo salva sempre). Prima quei ticket mancavano.
- Gli allegati delle email (foto, rapporti PDF) non entrano ancora nel ticket. Un rapporto d'intervento si carica nella scheda macchina con `upload_document`, come per `log_maintenance`.
- L'avviso «coinvolto» per email ha l'etichetta «Coinvolto in un intervento» (`send-email-notification`): va bene anche per una segnalazione, ma il testo è dell'app.
