# Migration 071 — L'anagrafica macchine si aggiorna dal campo

> **Cosa fa**:
> - **Macchine**: chiude `allow_all_machines`, che lasciava leggere e scrivere le macchine di qualsiasi organizzazione a chiunque fosse autenticato, operatori compresi. Da qui la lettura è limitata alla propria organizzazione, creano e modificano admin e tecnici, elimina solo l'admin.
> - **Componenti**: li creano e li modificano anche i tecnici (policy e `create_machine_component`). Eliminare resta da admin.
> - **Gruppi e pezzi**: `machine_components.parent_id` permette due livelli dentro una macchina (Imbottigliatrice Kosme → Tappatore → Testa tappante). Un trigger impedisce il terzo livello e i gruppi di un'altra macchina.
> - **Da rivedere**: `created_by`, `created_by_name`, `reviewed_at` e `reviewed_by` su macchine e componenti. Quello che crea un tecnico nasce "da rivedere"; quello che crea un admin, o che esiste già, è rivisto. Li scrive un trigger, non l'app.
> - **Dati di targa**: `nameplate` (JSONB) su macchine e componenti.
> - **Schemi elettrici**: nuova cartella documenti `schema_elettrico` in `add_machine_attachment`.
>
> **Tempo stimato**: 3 minuti.
>
> **Rischio**: basso.
> - Le policy nuove sulle macchine sono più strette di prima. Oggi in produzione c'è una sola organizzazione (`default`), con 59 macchine, e tutti i 39 utenti sono in quella: nessuno perde macchine che vedeva.
> - L'unica cosa che smette di funzionare è quella che non doveva funzionare: un operatore che scrive sulle macchine.
> - `create_machine_component` cambia firma. Si toglie la vecchia e si crea la nuova: tra i due comandi c'è un istante in cui la funzione non esiste. Va bene eseguirla in orario di lavoro, ma non mentre qualcuno sta aggiungendo un componente.

---

## 1. Esegui la migration

1. Apri `supabase/migrations/071_machines_field_registry.sql` dal repo e copia tutto.
2. Supabase → **SQL Editor** → **New query** → incolla → **Run**.

Risultato atteso: `Success. No rows returned`. Sono normali alcune NOTICE ("does not exist, skipping").

**Quando**: prima del merge della v5.38. Senza la 071 l'app nuova non si rompe, ma:
- "Nuova macchina" dal telefono funziona già, perché `allow_all_machines` lascia scrivere tutti;
- "Aggiungi gruppo/pezzo" da tecnico risponde "Serve la migration 071 per aggiungere componenti dal telefono";
- la cartella "Schemi elettrici" rifiuta l'upload con "Categoria non ammessa";
- i dati di targa non si salvano.

---

## 2. Verifica

```sql
-- Policy: niente più allow_all_machines
SELECT tablename, policyname, cmd
  FROM pg_policies
 WHERE tablename IN ('machines', 'machine_components')
 ORDER BY tablename, policyname;
```

Atteso: per `machine_components` → `comp_delete`, `comp_insert`, `comp_select`, `comp_update`; per `machines` → `machines_delete`, `machines_insert`, `machines_select`, `machines_update`. **Nessuna** `allow_all_machines`.

```sql
-- La funzione nuova, una sola versione
SELECT pg_get_function_identity_arguments(oid)
  FROM pg_proc WHERE proname = 'create_machine_component';

-- Nessuna macchina o componente esistente "da rivedere"
SELECT
  (SELECT count(*) FROM public.machines WHERE reviewed_at IS NULL) AS macchine_da_rivedere,
  (SELECT count(*) FROM public.machine_components WHERE reviewed_at IS NULL) AS componenti_da_rivedere;
```

Atteso:
- una sola riga che finisce con `_notes text, _parent_id uuid, _nameplate jsonb`;
- `0 | 0`.

Poi dall'app:

1. Da un telefono **tecnico**:
   - **Macchine** → **+ Nuovo macchinario** → nome, area, costruttore, dati di targa → **Salva**. La scheda si apre.
   - Tab **Pezzi** → **Aggiungi gruppo** ("Tappatore") → dentro il gruppo **Aggiungi pezzo** ("Testa tappante").
   - Tab **Doc** → **Carica documento** → **Schemi elettrici** → un PDF → compare nella cartella.
   - In testa alla scheda **non** c'è il cestino.
2. Da **admin**, console → **Macchinari**: la macchina nuova porta il segno **Da rivedere**. Aprila → **Segna come rivista**.
3. Da un telefono **operatore**: le macchine si vedono come prima.

```sql
-- Cosa è arrivato dal campo
SELECT 'macchina' AS cosa, name, created_by_name, created_at
  FROM public.machines WHERE reviewed_at IS NULL
UNION ALL
SELECT 'componente', name, created_by_name, created_at
  FROM public.machine_components WHERE reviewed_at IS NULL
ORDER BY created_at DESC;
```

---

## Rollback

Per tornare indietro, esegui `supabase/migrations/071_machines_field_registry_down.sql`. Rimette:
- `allow_all_machines`, cioè il buco di prima;
- i componenti di nuovo solo admin;
- la `create_machine_component` della 021;
- la whitelist della 062.

**Si perdono** i gruppi (i pezzi tornano tutti allo stesso livello), chi ha creato cosa, lo stato di revisione e i dati di targa. Se servono, prima salva il risultato di:

```sql
SELECT id, name, parent_id, created_by_name, reviewed_at, nameplate FROM public.machine_components;
SELECT id, name, created_by_name, reviewed_at, nameplate FROM public.machines;
```

I file caricati in **Schemi elettrici** restano, con l'etichetta grezza `schema_elettrico`. Nel down c'è la query per spostarli in **Schede tecniche**.
