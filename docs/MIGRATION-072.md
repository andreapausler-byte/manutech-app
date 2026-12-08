# Migration 072 — Scadenze in giorni di calendario

> **Cosa fa**: le scadenze delle manutenzioni si contano sul calendario italiano, non più a blocchi di 24 ore dall'ora dell'ultimo intervento. Vale per:
> - le **notifiche push** di scadenza (il controllo di ogni mattina);
> - il **KPI «piani scaduti»** della dashboard di ottimizzazione;
> - le scadenze che legge l'**assistente AI**: storico macchina, panoramica piani, preventive scadute.
>
> Due funzioni nuove, `plan_due_date` e `plan_days_left`, fanno il calcolo in un posto solo. Le altre cinque funzioni sono copiate dalla loro ultima versione (065, 037, 030, 045), con cambiato solo il calcolo della scadenza. **Nessun dato toccato.**
>
> **Tempo stimato**: 1 minuto.
>
> **Rischio**: basso. Una scadenza può arrivare **un giorno prima** di come la contava il sistema finora. L'8/12 cambiavano 8 piani su 26, per esempio i tre controlli del chiller HIROSS: da «scade oggi» a «scaduta da 1 giorno». Le notifiche già partite non si ripetono: un piano scaduto viene ricordato come prima, ogni 3 giorni, e da qui col conteggio giusto.

---

## Perché

Un piano da 180 giorni fatto il 10 giugno alle 15 «scadeva oggi» fino alle 15 dell'8 dicembre, anche se in calendario era scaduto il 7. Chi guarda la bacheca conta i giorni del calendario, e da v5.44 li contano così anche l'app e il connettore di Claude.

La regola è la stessa ovunque:

- **scadenza** = giorno dell'ultimo intervento (o della creazione del piano) + N giorni;
- **giorni mancanti** = scadenza − oggi: 0 vuol dire «scade oggi», un numero negativo «scaduta».

| Dove | File |
|---|---|
| App | `src/lib/maintenanceStatus.js` |
| Connettore Claude e riepilogo settimanale | `supabase/functions/_shared/planDue.ts` |
| Database | `plan_due_date` / `plan_days_left` (questa migration) |

---

## 1. Esegui la migration

1. Apri `supabase/migrations/072_plan_calendar_days.sql` dal repo e copia tutto.
2. Supabase → **SQL Editor** → **New query** → incolla → **Run**.

Risultato atteso: `Success. No rows returned`.

**Quando**: va bene in qualunque momento, prima o dopo il merge della v5.44. Finché manca, l'app conta già in giorni di calendario, ma le notifiche e l'assistente possono dire un giorno di meno.

---

## 2. Verifica

```sql
-- Le due funzioni nuove
SELECT plan_due_date('2026-06-10 15:00+02', 180) AS scadenza,  -- 2026-12-07
       plan_due_date('2026-06-09 22:30+00', 180) AS mezzanotte; -- 2026-12-07 (00:30 italiane del 10/6)

-- I piani in scadenza o scaduti, come li vede ora il sistema
SELECT p.name,
       plan_due_date(COALESCE(l.last_at, p.created_at), p.frequency_days) AS scadenza,
       plan_days_left(COALESCE(l.last_at, p.created_at), p.frequency_days) AS giorni
  FROM public.maintenance_plans p
  LEFT JOIN (SELECT plan_id, max(performed_at) AS last_at
               FROM public.maintenance_logs GROUP BY plan_id) l ON l.plan_id = p.id
 WHERE p.frequency_days > 0
 ORDER BY giorni
 LIMIT 10;
```

Atteso: `2026-12-07 | 2026-12-07`. Poi l'elenco deve coincidere con il semaforo dell'app (Manutenzione in console): stessi giorni e stessa scritta («Scade oggi», «Scaduta da 1g»…).

---

## Rollback

Esegui `supabase/migrations/072_plan_calendar_days_down.sql`. Rimette le cinque funzioni com'erano e toglie `plan_due_date` e `plan_days_left`.

L'app e il connettore continuano a contare in giorni di calendario: dopo il rollback, notifiche e assistente possono dire un giorno diverso dall'app.
