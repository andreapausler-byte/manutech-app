# Migration 074 — Chiusura a pulsanti: causa, azione, ore

> **Cosa fa**: il tecnico chiude una segnalazione con tre tocchi: **causa** (Usura · Rottura · Elettrico/sensore · Regolazione · Errore d'uso · Altro), **azione** (Sostituito · Riparato · Regolato · Pulito · Ripristinato · Altro) e **ore** (30′ · 1h · 2h · 4h · Altro). Il testo diventa facoltativo. La 074:
> - aggiunge a `reports` tre colonne facoltative: `closure_cause_code`, `closure_action_code`, `closure_codes_source`, con un controllo sui valori ammessi e un indice per i guasti ripetuti;
> - cambia il KPI **MTTR** di Ottimizzazione: diventa la media delle ore di lavoro dichiarate in chiusura, non più la vita del ticket;
> - conta le **cause dei guasti** sui codici, non sul testo libero.
>
> **Nessun dato toccato.** I testi di chiusura restano dove sono. Le segnalazioni vecchie restano senza codice finché non esegui il passo facoltativo (§3).
>
> **Tempo stimato**: 1 minuto, più 1 minuto per lo storico.
>
> **Rischio**: basso. Le colonne nuove possono restare vuote. La funzione del cruscotto resta solo per admin, come nella 072.

---

## Perché

- **Il testo libero non si conta.** Su 249 segnalazioni chiuse, 206 hanno una causa scritta a mano: «Usura», «Usura da lavoro», «usura», «Usura da lavori»… Il pannello «Cause più frequenti» le contava come voci diverse. Con i pulsanti l'admin vede per ogni macchina quante volte si è rotta e per cosa, senza leggere.
- **L'MTTR misurava l'attesa, non la riparazione.** Negli ultimi 90 giorni il cruscotto diceva **1163 ore**: è il tempo medio fra apertura e chiusura del ticket, comprese le settimane in cui resta aperto in attesa. Le ore di lavoro dichiarate in chiusura dalle stesse 79 segnalazioni danno **1,9 ore**. Dalla 074 il KPI usa queste.
- **Scrivere costa, toccare no.** Il 43% delle chiusure dura entro mezz'ora e il 70% entro un'ora. Per questi lavori il campo di testo obbligatorio era il passo più lento. Ora la nota si scrive o si detta solo se aggiunge qualcosa.

In più, l'app chiede **una riga sul perché** in due casi soltanto. Il primo è un guasto ripetuto: stessa causa sulla stessa macchina entro 30 giorni (oggi 28 casi su 10 macchine). Il secondo è una macchina con criticità *alta*. Per tutti gli altri casi niente.

---

## 1. Esegui la migration

1. Apri `supabase/migrations/074_closure_codes.sql` dal repo e copia tutto.
2. Supabase → **SQL Editor** → **New query** → incolla → **Run**.

Risultato atteso: `Success. No rows returned`.

**Quando**: subito prima del merge della v5.49, o subito dopo. L'app funziona anche senza la 074: la chiusura si salva lo stesso, con i testi. Però finché la 074 manca i pulsanti scelti non restano, e l'avviso «stesso guasto entro 30 giorni» non scatta. Meglio prima. La 074 da sola, con l'app vecchia, cambia solo il cruscotto Ottimizzazione: MTTR in ore di lavoro, cause per codice.

---

## 2. Verifica

```sql
-- Le tre colonne ci sono (3 righe)
SELECT column_name FROM information_schema.columns
 WHERE table_name = 'reports'
   AND column_name IN ('closure_cause_code', 'closure_action_code', 'closure_codes_source');

-- I tre controlli sui valori ci sono (3 righe)
SELECT conname FROM pg_constraint
 WHERE conname LIKE 'reports_closure_%_check';

-- Il cruscotto usa le ore di lavoro (deve dire closure_hours)
SELECT prosrc LIKE '%''mttr_basis'', ''closure_hours''%' AS mttr_su_ore
  FROM pg_proc WHERE proname = 'get_optimization_dashboard';
```

Poi in app:

1. Da telefono, come tecnico, chiudi una segnalazione di prova: tocca **Usura**, **Sostituito**, **30′** → **Chiudi**. Nessun testo da scrivere.
2. In console apri la stessa segnalazione: la chiusura mostra causa Usura, azione Sostituito e mezz'ora di lavoro.
3. Console → **Ottimizzazione**: l'MTTR è in ore di lavoro (sottotitolo «Ore di lavoro medie per guasto»), il pannello si chiama «Cause dei guasti».

---

## 3. Facoltativo: i codici alle chiusure vecchie

`supabase/migrations/074_closure_codes_history.sql` dà causa e azione alle **198 chiusure** scritte a mano prima della v5.49. Così il pannello delle cause e l'avviso dei guasti ripetuti partono con lo storico invece che da zero.

- I 207 testi sono stati letti e classificati **uno per uno, a mano** (10/12/2026). Nel file c'è una riga per ticket, con il codice TK e il riassunto del testo: si può rivedere prima di eseguire. Ne restano fuori 9: «nd», rimandi ad altri ticket e TK-26266-01, che è stato riaperto.
- Risultato: usura 90, altro 33, regolazione 30, elettrico 25, rottura 14, errore d'uso 5; azione sostituito 102, regolato 28, riparato 24, altro 15, pulito 14, ripristinato 8.
- Non tocca i testi, né le chiusure che hanno già un codice scelto in app, né `updated_at`: spegne il trigger `trg_reports_updated` solo dentro la propria transazione. Senza, 198 segnalazioni vecchie risulterebbero «aggiornate oggi» nelle liste e nei KPI.
- I codici escono come **«Dedotte dal testo»** (`closure_codes_source = 'storico'`). In console, sulla chiusura, compare «Dedotte dal testo — giuste?» con **Sì** e **Correggi**.

Si esegue come la 074 (SQL Editor → incolla → Run), **dopo** la 074: senza, si ferma con «Esegui prima 074_closure_codes.sql». In fondo restituisce il conteggio per causa. Annullarlo: c'è la query in testa al file, che toglie solo i codici «storico».

---

## Rollback

`supabase/migrations/074_closure_codes_down.sql`: rimette la funzione del cruscotto della 072 e toglie indice, controlli e colonne. **I codici scelti si perdono**, i testi restano. Prima del rollback riporta l'app alla v5.48: l'app nuova senza colonne salva lo stesso, ma senza codici.

Provata su Postgres 16 locale:
- 074 applicata due volte di fila;
- MTTR sulle ore, che esclude le ore vuote e le altre organizzazioni;
- cause per codice e conteggio delle chiusure senza codice;
- valori non ammessi rifiutati, anche per `closure_codes_source`;
- ruolo tecnico respinto dal cruscotto;
- rollback (torna l'MTTR sulla vita del ticket) e riapplicazione;
- storico su 198 segnalazioni:
  - salta quella già codificata a mano e quella riaperta;
  - `updated_at` intatto e trigger di nuovo attivo;
  - seconda esecuzione senza effetti;
  - annullamento;
  - errore chiaro senza la 074.
