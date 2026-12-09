# Migration 074 — Interventi registrati: solo cose della propria organizzazione

> **Cosa fa**: un intervento registrato (`maintenance_logs`) può nominare solo macchina, piano, pezzo e segnalazione della propria organizzazione, e piano, pezzo e segnalazione devono essere di quella macchina. Quattro cose:
> - `maintenance_log_refs_ok`: funzione nuova che fa il controllo, usata dalle policy;
> - `create_maintenance_log`: la RPC della 028 con lo stesso funzionamento, più un controllo e un messaggio per ogni riferimento;
> - policy `mlogs_insert`: solo admin e tecnico, come la RPC, e riferimenti controllati;
> - policy `mlogs_update`: riferimenti della propria organizzazione.
>
> **Nessun dato toccato.** L'app non cambia.
>
> **Tempo stimato**: 1 minuto.
>
> **Rischio**: basso. L'app registra già solo interventi coerenti. Le righe esistenti non vengono ricontrollate e si possono sempre correggere.

---

## Perché

Fino alla 073 nessuno controllava a chi appartenessero i riferimenti di un intervento:

- **La RPC `create_maintenance_log`** (028) scrive l'organizzazione di chi chiama, ma accetta qualunque macchina, piano, pezzo e segnalazione.
- **La policy `mlogs_insert`** (020) controlla solo l'organizzazione della riga, e la controlla per qualunque ruolo. Un operatore poteva quindi scrivere un intervento con un insert diretto, che la RPC gli nega.
- **La policy `mlogs_update`** non controlla i riferimenti.

Con l'iscrizione aperta (`signup-org`) chiunque può avere un'organizzazione sua. Al suo admin basta l'id di un nostro piano per registrarci sopra un intervento. Noi non vedremmo la riga, ma le scadenze (065, 072) cercano l'ultimo intervento del piano senza guardare l'organizzazione: il piano risulterebbe fatto e sparirebbe dagli scaduti. Provato in locale: prima della 074 riesce sia con la RPC sia con l'insert diretto.

Lo strumento MCP `log_maintenance` (PR #307) fa già tutti questi controlli da sé. La 074 li porta nel database, così valgono per chiunque scriva.

---

## 1. Esegui la migration

1. Apri `supabase/migrations/074_maintenance_log_org_guard.sql` dal repo e copia tutto.
2. Supabase → **SQL Editor** → **New query** → incolla → **Run**.

Risultato atteso: `Success. No rows returned`.

**Quando**: in qualunque momento, prima o dopo il merge della PR #307: le due cose non dipendono l'una dall'altra. Meglio prima che un'altra organizzazione si iscriva.

---

## 2. Verifica

```sql
-- Le due policy di scrittura usano il controllo nuovo (2 righe: mlogs_insert, mlogs_update)
SELECT policyname, cmd FROM pg_policies
 WHERE tablename = 'maintenance_logs'
   AND (qual LIKE '%maintenance_log_refs_ok%' OR with_check LIKE '%maintenance_log_refs_ok%');

-- La RPC ha i controlli (deve dire true)
SELECT prosrc LIKE '%Piano non trovato su questo macchinario%' AS con_controlli
  FROM pg_proc WHERE proname = 'create_maintenance_log';
```

Poi nell'app, da tecnico:

1. Su una macchina con un piano: **Fatto — Registra** (o **Registra** dalla scheda). L'intervento entra e la scadenza riparte.
2. Su una segnalazione aperta della scheda: **Risolvi e registra**.
3. Apri un intervento già registrato e aggiungi una nota.

---

## Le righe che esistono già

Il 9/12 gli interventi in produzione erano 126, tutti della stessa organizzazione e tutti registrati da admin o tecnici. 124 rispettano anche le regole nuove. I 2 del 6/3/2026 sono legati a segnalazioni vecchie, senza `machine_id`, di macchine rinominate dopo:

| Intervento | Segnalazione | Nome sulla segnalazione | Nome di oggi |
|---|---|---|---|
| Risolto: Rumore anomalo | TK-26062-01 | Depalletizzatore EMS | «Depalletizzatore » (con uno spazio in fondo) |
| Risolto: Rottura inverter | TK-26063-05 | Sorting Machine 2 | Macchina montaggio tappi (doppia) |

La 074 non li tocca: le regole valgono per le scritture nuove, e chi aggiorna un intervento deve solo restare nella propria organizzazione, senza il vincolo della stessa macchina. Note, foto e correzioni restano possibili, e il caso è provato.

Per contare le righe fuori regola, ora o dopo:

```sql
SELECT count(*) FROM maintenance_logs l
 WHERE NOT EXISTS (SELECT 1 FROM machines m WHERE m.id = l.machine_id AND m.org_id = l.org_id)
    OR (l.plan_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM maintenance_plans p
          WHERE p.id = l.plan_id AND p.org_id = l.org_id AND p.machine_id = l.machine_id))
    OR (l.component_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM machine_components c
          WHERE c.id = l.component_id AND c.org_id = l.org_id AND c.machine_id = l.machine_id))
    OR (l.report_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM reports r JOIN machines m ON m.id = l.machine_id
          WHERE r.id = l.report_id AND r.org_id = l.org_id
            AND (r.machine_id = l.machine_id OR (r.machine_id IS NULL AND r.machine = m.name))));
-- 9/12: 2 (i due qui sopra)
```

**Fuori dalla 074, da sapere**: 9 segnalazioni aperte senza `machine_id` portano un nome che oggi non corrisponde a nessuna macchina. Già adesso l'app non le mostra in nessuna scheda macchina, quindi «Risolvi e registra» non le raggiunge. La 074 usa la stessa regola, e per loro non cambia niente. Si sistemano dando a ciascuna la sua macchina.

---

## Rollback

`supabase/migrations/074_maintenance_log_org_guard_down.sql`: rimette le policy della 020 e la RPC della 028, e toglie `maintenance_log_refs_ok`.

Provata su Postgres 16 locale, con due organizzazioni:
- **Passano**: un intervento coerente (piano, pezzo, segnalazione); una segnalazione vecchia con il solo nome; l'insert diretto coerente; una nota dopo che la segnalazione ha cambiato macchina; una nota dopo che la macchina è stata rinominata.
- **Sono rifiutati, ciascuno col suo messaggio**: piano, pezzo o segnalazione di un'altra macchina; piano o macchina di un'altra organizzazione.
- **Bloccati dalla RLS**: gli stessi casi fatti con l'insert diretto; l'operatore con la RPC e con l'insert diretto; l'admin di un'altra organizzazione sulla nostra macchina e sul nostro piano.
- **Senza permesso**: `anon` non può chiamare la funzione.
- **Rollback e riapplicazione**: dopo il rollback si torna esattamente a prima (l'estraneo riesce di nuovo); la migration rieseguita due volte di fila dà lo stesso risultato.
