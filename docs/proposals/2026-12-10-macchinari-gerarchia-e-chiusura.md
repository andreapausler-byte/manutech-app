# Macchinari: gerarchia e chiusura — verifica del riepilogo e piano a fasi

**Data**: 10/12/2026
**Da**: il riepilogo «ManuTech — Macchinari e segnalazioni: riepilogo per l'implementazione»
**Regola guida**: ogni cosa nuova non aggiunge nemmeno un tocco al lavoro del tecnico. Norme, codici e KPI restano lato admin.
**Vincolo**: nessuna modifica distruttiva ai dati di Birra Amarcord.

---

## 1. Cosa c'è oggi (database al 10/12/2026)

| Punto del riepilogo | Oggi | Cosa manca |
|---|---|---|
| §1 Gerarchia | Area → Macchina → gruppi e pezzi (due livelli, `machine_components`, 12 righe). 6 aree, 70 macchine, 1 senza area. | Lo **Stabilimento** non esiste come tabella (e nemmeno `organizations`: le migration 032-035 non sono mai state eseguite). Il **Sistema/Linea** non esiste. |
| §2 Codice parlante | Le macchine hanno solo il nome. `qr_code` è vuoto su tutte e 70: il QR stampato è un link `/machines/<id>`. | Un codice unico per org. |
| §3 Libreria Tipo → Modello → Istanza | Non esiste. | Tutto. |
| §4 Criticità A/B/C | La colonna `criticality` c'è, ma vale `media` su tutte e 70. | I valori A/B/C e chi li assegna. |
| §5 Posizione funzionale | Non esiste: il pezzo *è* la posizione. | Tabella delle installazioni. |
| §6 Chiusura in due tocchi | Causa e azione si scrivono a mano (`closure_root_cause`, `closure_action`), le ore si scrivono a mano. | Pulsanti salvati come codici. |
| §7 Vista linea | La mappa dell'impianto colora le macchine per stato (v5.3x). | La linea e l'ordine delle macchine nella linea. |
| §8 QR, ricambi critici | Il QR c'è (link alla scheda). `spare_part_compatibility` esiste dalla 022 ma ha 0 righe, e `spare_parts` non ha un `component_id`. | Il legame ricambio → pezzo. |
| §11 Indeex | Nessun accesso ai dati. | Solo un identificativo esterno, quando servirà. |

Le aree oggi:

| Area | Macchine |
|---|---|
| Cantina | 32 |
| Confezionamento Veloce 1 | 15 |
| Ausiliari | 14 |
| Depurazione | 4 |
| Sala Cottura | 4 |
| Linea Veloce | 0 |

«Linea Veloce» è un'area vuota. «Confezionamento Veloce 1» è in realtà una linea dentro Confezionamento. C'è un doppione da togliere: «FV 32 - 761hL».

### Le chiusure, in numeri

- **249** segnalazioni chiuse. **206** hanno una causa scritta a mano. Le varianti per la stessa cosa sono tante: «Usura», «Usura da lavoro», «usura», «Usura da lavori»… Il pannello «Cause più frequenti» le contava come voci diverse.
- Ore di lavoro dichiarate: il **43%** delle chiusure dura entro mezz'ora, il **70%** entro un'ora.
- **MTTR**: il cruscotto diceva **1163 ore** negli ultimi 90 giorni. È la vita del ticket, comprese le settimane in cui resta aperto. Le ore di lavoro dichiarate dalle stesse 79 chiusure danno **1,9 ore**.
- **Guasti ripetuti** (stessa causa, stessa macchina, entro 30 giorni): 28 casi su 10 macchine.
- **42 segnalazioni aperte**, in media da 107 giorni. Molte sono lavoro finito mai chiuso: vanno ripulite prima della vista linea, altrimenti la linea è tutta rossa.

---

## 2. Decisioni prese

| Domanda | Decisione | Perché |
|---|---|---|
| Quanti tocchi per chiudere | **Tre**: causa, azione, ore. Nota facoltativa (scritta o dettata). | Le ore servono all'MTTR vero. Con i pulsanti costano un tocco. |
| Pulsanti delle ore | **30′ · 1h · 2h · 4h · Altro** | Coprono più del 90% delle chiusure. «Altro» apre il numero. |
| Cause | **Usura · Rottura · Elettrico/sensore · Regolazione · Errore d'uso · Altro** | Le 5 del riepilogo più «Elettrico/sensore»: fusibili, sensori e PLC sono una parte grossa dei guasti di linea e finivano in «Altro». |
| Azioni | **Sostituito · Riparato · Regolato · Pulito · Ripristinato · Altro** | Le 4 del riepilogo più «Ripristinato» (reset, riarmo, riavvio) e «Altro». |
| Riga di analisi in più | Solo se lo **stesso guasto si ripete entro 30 giorni** sulla stessa macchina, o se la macchina ha criticità **alta** (sarà la classe A). | Il riepilogo lasciava la soglia da definire: 30 giorni prende i 28 casi veri senza disturbare il resto. |
| ISO 14224 | Ogni codice ha la sua voce ISO (Annex B), visibile solo all'admin. | Norme sotto il cofano. |
| Rosso nella vista linea | Solo per segnalazioni **alta/critica aperte** o macchina **fuori servizio**. | Con le 42 aperte vecchie, «una segnalazione aperta qualsiasi» colorerebbe di rosso mezza linea. |
| Codice macchina | **Senza prefisso di sito** (niente `AP-`) finché il sito è uno. | Si aggiunge quando arriva il secondo stabilimento. |
| Posizione funzionale, libreria, Indeex | **Rimandati.** | Vedi §4. |

---

## 3. Fasi

### Fase A — Chiusura a pulsanti (v5.49, fatta)

- Il tecnico chiude con causa, azione e ore, a pulsanti, dal telefono, dalla console e dalla chiusura vocale. La chiusura vocale propone causa e azione da quello che ha detto, e lui conferma.
- I codici vanno in `reports.closure_cause_code`, `closure_action_code` e `closure_codes_source` (migration 074).
- I testi restano: se il tecnico non scrive niente ci va il nome del pulsante, così ricerca, «casi simili», assistente e biblioteca non cambiano.
- L'MTTR si calcola sulle ore di lavoro. Le «Cause dei guasti» si contano sui codici.
- Per lo storico c'è un file facoltativo: 198 chiusure classificate dal testo, segnate «Dedotte dal testo», da confermare in console.

Dettagli in `docs/MIGRATION-074.md` e nel CHANGELOG.

### Fase B — Linee, codice macchina, criticità (dopo il merge della PR aree)

- Tabella `lines` (org, area, nome, ordine) e `machines.line_id` e `machines.line_position`, facoltativi.
- Confezionamento: la linea attuale («Confezionamento Veloce 1» → Linea 1), la linea lenta, la linea fusti.
- `machines.code`: unico per org, proposto da area + linea + nome, modificabile.
- `criticality`: A/B/C al posto di bassa/media/alta. Si assegna in console, mai dal telefono.
- Prima: togliere «Linea Veloce» (vuota), rinominare l'area in «Confezionamento», togliere il doppione «FV 32 - 761hL».
- MCP: `create_machine` e `update_machine` accettano linea, codice e criticità.

### Fase C — Vista linea (desktop)

- Le macchine della linea in fila, nell'ordine di `line_position`, una casella per macchina:
  - **verde**: a posto;
  - **giallo**: manutenzione in scadenza;
  - **rosso**: segnalazione alta/critica aperta, o macchina fuori servizio.
- Un clic apre la scheda. Riusa i colori di `mapStatus` della mappa.
- Prima della vista: ripulire le 42 segnalazioni aperte vecchie.

---

## 4. Cosa resta fuori, e perché

- **§5 Posizione funzionale e installazioni**: cambia il modello dei pezzi. Oggi i pezzi sono 12 su 70 macchine. Conviene deciderla sui dati che la Fase A comincia a raccogliere (quante volte si cambia davvero un pezzo e lo si rimonta altrove), non prima.
- **§3 Libreria Tipo → Modello → Istanza** e **§10 catalogo condiviso**: hanno senso con il secondo cliente. Con un'org sola sono costo senza ritorno. Il primo passo utile e piccolo resta riempire `spare_part_compatibility` (quali ricambi vanno su quale pezzo).
- **§11 Indeex**: senza accesso ai dati non c'è niente da provare. L'identificativo esterno (`external_id` su macchine e linee) si aggiunge nella Fase B solo se costa una colonna.
- **§1 Stabilimento**: arriva con la multi-tenancy (032-035), insieme al prefisso del codice.

---

## 5. Cosa guardare dopo una settimana di Fase A

- Le chiusure si fanno davvero in tre tocchi?
- Quante note restano vuote?
- L'avviso «stesso guasto entro 30 giorni» è utile o è rumore?
- In console, quanti codici «Dedotte dal testo» vanno corretti, a partire da «Altro» (33).
