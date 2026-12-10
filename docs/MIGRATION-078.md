# Migration 078 — La vista delle segnalazioni rispetta le regole di chi legge

> **Cosa fa**: chiude l'ultimo buco trovato dal controllo di sicurezza di Supabase dopo le 075-077.
> - La vista `reports_with_planning` gira con i permessi di chi legge.
> - Chi non ha un account non la legge più.
> - Lo scadenzario delle manutenzioni lo lancia solo il job programmato.
>
> **Nessun dato toccato. Per chi lavora in Birra Amarcord non cambia niente**: la lista segnalazioni dell'admin mostra gli stessi badge «da pianificare / pianificato».
>
> **Tempo stimato**: 1 minuto.
>
> **Rischio**: basso.

---

## Perché è urgente

`reports_with_planning` (migration 055) è la vista che dà alla lista segnalazioni dell'admin lo stato di pianificazione. L'ha creata il proprietario del database, e una vista così gira con i permessi di chi l'ha creata: le policy di `reports` non valgono.

E la vista era leggibile anche da `anon`, cioè da **chiunque abbia la chiave pubblica dell'app**, che sta nel codice del sito. Senza account si leggevano tutte le segnalazioni:
- titoli e descrizioni;
- chi le ha aperte e a chi sono assegnate;
- i link delle foto.

La 075 chiudeva la tabella, ma non questa porta laterale. Il controllo di sicurezza di Supabase (Advisors → Security) la segna come errore: *Security Definer View*.

C'è anche `check_maintenance_deadlines`, lo scadenzario delle manutenzioni (065). Gira ogni mattina alle 4:45 UTC con pg_cron. Chiunque poteva lanciarlo e far partire in anticipo gli avvisi di scadenza. Non legge e non mostra dati, ma non deve chiamarlo nessun altro.

---

## 1. Esegui la migration

1. Apri `supabase/migrations/078_reports_view_invoker.sql` dal repo e copia tutto.
2. Supabase → **SQL Editor** → **New query** → incolla → **Run**.

Risultato atteso: `Success. No rows returned`.

**Quando**: subito, dopo le 077, 075 e 076. Non dipende dal merge della PR.

---

## 2. Verifica

```sql
SELECT
  (SELECT 'security_invoker=true' = ANY (reloptions) FROM pg_class
    WHERE relname = 'reports_with_planning' AND relnamespace = 'public'::regnamespace) AS vista_con_permessi_di_chi_legge,
  NOT has_table_privilege('anon', 'public.reports_with_planning', 'SELECT') AS anonimo_fuori,
  NOT has_function_privilege('anon', 'public.check_maintenance_deadlines()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.check_maintenance_deadlines()', 'EXECUTE') AS scadenzario_solo_cron;
```

Risultato atteso: una riga, tre `true`.

Poi in app, come admin: apri **Segnalazioni**. I badge «da pianificare» e «pianificato» accanto ai titoli ci sono come prima.

---

## Rollback

`supabase/migrations/078_reports_view_invoker_down.sql` rimette vista e funzione com'erano il 10/12/2026. **Riapre il buco**.

---

## Come è stata provata

Su Postgres 16 locale. La vista è quella della 055, di proprietà di `postgres`, con i grant di Supabase. Interventi e legami hanno le loro policy per org, come sul database.

**Prima**, senza account si leggevano tutte e 3 le segnalazioni, anche quella dell'altra org. Lo stesso valeva per un account senza profilo e per un tecnico. Senza account si lanciava lo scadenzario.

**Dopo**:
- senza account: «permission denied», sia sulla vista sia sullo scadenzario;
- account senza profilo: 0 righe;
- tecnico: le 2 segnalazioni della sua org, con il badge giusto («pianificato» su quella con un intervento, «da pianificare» sull'altra);
- admin di un'altra org: 0 righe di Birra Amarcord.

Rieseguita senza errori. Il rollback rimette i grant di prima, e la riapplicazione ridà gli stessi risultati.

Sul database lo scadenzario gira come `postgres` (`cron.job`: `maintenance-deadlines`, `45 4 * * *`), che il permesso lo mantiene.
