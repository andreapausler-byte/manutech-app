# Migration 073 — File della macchina senza sovrascritture

> **Cosa fa**: ogni modifica ai file di una macchina tocca solo il file su cui lavori. Prima la console riscriveva tutto l'elenco dei file a ogni stella, eliminazione o caricamento, partendo da quello che aveva sullo schermo. Due funzioni nuove e una corretta:
> - `update_machine_attachment`: stella, cartella, nome di un file;
> - `remove_machine_attachment`: toglie un file dalla scheda;
> - `add_machine_attachment`: quella della 071, ora con la riga bloccata mentre scrive.
>
> **Nessun dato toccato.**
>
> **Tempo stimato**: 1 minuto.
>
> **Rischio**: basso. Permessi come per modificare una macchina (admin e tecnico della stessa organizzazione). Eliminare toglie il file dalla scheda ma lo lascia nell'archivio, come faceva già la console: lo stesso file può stare anche in un ticket, in una chat o in un intervento.

---

## Perché

Due problemi visti in produzione:

- **Trascinando più file insieme se ne salvava uno solo.** I caricamenti partivano tutti dallo stesso elenco, e ognuno cancellava gli altri.
- **Una foto dal telefono poteva sparire.** Con la scheda aperta in console, la prima stella o il primo file caricato in console riscrivevano l'elenco senza la foto appena arrivata dal campo.

Con la 073 la console aggiunge, modifica e toglie un file alla volta, e il server legge l'elenco del momento con la riga bloccata: due scritture insieme entrano tutte e due.

---

## 1. Esegui la migration

1. Apri `supabase/migrations/073_machine_attachment_edit.sql` dal repo e copia tutto.
2. Supabase → **SQL Editor** → **New query** → incolla → **Run**.

Risultato atteso: `Success. No rows returned`.

**Quando**: in qualunque momento, prima o dopo il merge della v5.45. Finché manca, la console usa il salvataggio di prima, ma rilegge la macchina subito prima di scrivere. Il rischio resta, molto più piccolo. I caricamenti multipli funzionano già senza la 073, perché passano uno alla volta da `add_machine_attachment`.

---

## 2. Verifica

```sql
-- Le due funzioni nuove ci sono
SELECT proname FROM pg_proc
 WHERE proname IN ('update_machine_attachment', 'remove_machine_attachment');

-- add_machine_attachment blocca la riga (deve dire true)
SELECT prosrc LIKE '%FOR UPDATE%' AS con_blocco
  FROM pg_proc WHERE proname = 'add_machine_attachment';
```

Poi in console:

1. Apri una macchina → **Documentazione**.
2. Trascina 3 file insieme in una cartella: devono entrare tutti e 3.
3. Metti la stella su un file e cambiagli nome dall'anteprima a destra.

---

## 3. I due file del Soffiante Keaser

«Manuale di servizio DBS.pdf» e «Manuale S C DBS.pdf» hanno la cartella `pdf`, che non esiste: li aveva creati il vecchio modulo «Modifica macchina». Dalla v5.45 si vedono in **Documentazione → Senza cartella**: scegli la cartella dall'anteprima a destra (serve la 073).

---

## Rollback

`supabase/migrations/073_machine_attachment_edit_down.sql`: toglie le due funzioni e rimette `add_machine_attachment` della 071. La console torna da sola al salvataggio di prima.

Provata su Postgres 16 locale: modifiche, eliminazione ripetuta, cartella non ammessa, nome vuoto, ruolo operatore, altra organizzazione, due scritture contemporanee (entrano tutte e due), rollback e riapplicazione.
