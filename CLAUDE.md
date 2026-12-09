# ManuTech — Claude Code Context

## Current focus

*Aggiorna queste 3 righe quando inizi una sessione di lavoro. Sono il "tu sei qui" del progetto. Si aggiornano spesso — anche più volte a settimana.*

- **Fase**: **Macchine dal campo**. La v5.38 è in `master` (PR #295, migration 071 eseguita l'8/12). La v5.39 trasforma la scheda macchina in uno strumento per completarla: in fondo i tasti Carica (foto, foto dal telefono, documenti) e Registra (intervento sulla macchina o su un pezzo); Segnala passa nel tab Segnalazioni. La v5.38 arriva dopo la v5.37 (Oggi del tecnico, in `master`, PR #294). Dal telefono il tecnico crea e modifica macchine e pezzi (due livelli, «pezzi dentro i pezzi») e piani di manutenzione; i moduli chiedono nome, area e foto (macchina e targhetta), il resto è in «Altri dati». Scheda macchina in quattro tab (Documenti · Pezzi · Segnalazioni · Manutenzione), aperta su Documenti; cartella Schemi Elettrici; QR che apre la scheda con la fotocamera; elenco Macchine per i guanti. L'admin rivede dopo, da «Dal campo, da rivedere» in console. Regola guida: interfaccia e logica semplici. Dettagli nel CHANGELOG.
- **Branch corrente**: `claude/vigilant-ride-v7impm-074`, da `master` dopo la PR #306. v5.48 (PR #307, in `master` dal 9/12): il server MCP registra gli interventi eseguiti (`log_maintenance`: piano, ditta esterna, foglio di lavoro, PDF collegati; stessi effetti di «Registra» nell'app) e lo storico interventi dice ditta, numero del foglio e documenti. v5.49 (PR #308): migration 074, **eseguita il 9/12**: un intervento registrato può nominare solo macchina, piano, pezzo e segnalazione della propria org (RPC `create_maintenance_log` e policy di scrittura di `maintenance_logs`).
- **Prossimo step**: (00000000000) **MCP interventi**: PR #307 unita il 9/12 (il merge pubblica la funzione `mcp`) e 074 eseguita; ricaricare il connettore e registrare da Claude i 7 fogli Proservice del 9/12 sui tre gruppi frigo (FdL 482-488, PDF già caricati) e controllare in app scadenze e notifiche; decidere se spostare la logica di «Registra» in una RPC unica per app e MCP (proposta nella PR). (0000000000) **console Macchinari**: merge della PR e prova (3 file trascinati insieme entrano tutti); spostare nella cartella giusta i 2 file «Senza cartella» della Soffiante Keaser; completare le schede partendo da quelle a 0/5 (35 macchine su 60 senza nessun file, 0 schemi elettrici); poi, se serve, «Cosa manca» come tabella per tutto l'impianto e il report fotografico da esportare. (000000000) **macchine dal campo**: far passare un tecnico su 2-3 macchine vere (Kosme per prima: gruppi Sciacquatrice, Riempitrice, Tappatore corona); ristampare i QR dalla console (i vecchi, JSON, non si aprono con la fotocamera); caricare gli schemi elettrici dei quadri; guardare dopo una settimana quante righe finiscono in «Dal campo, da rivedere» e se l'avviso «Esiste già?» evita i doppioni. **Fase 3**: lettura AI della foto della targhetta in `nameplate` (edge function con output strutturato, domande sui dati incerti, confronto con la scheda esistente). Caso di prova: targhetta Kosme dell'8/12 (scheda corretta a mano: anno 2008, matricola FO 118501; foto della targhetta caricata l'8/12). **Fase 4**: documenti offline e «Chiedi alla macchina». (00000000) **oggi**: provarlo con i tecnici per una settimana. Domande: «I miei» con i ticket non assegnati è troppo affollato? Il pallino «in ritardo» spinge a chiudere i 14 interventi pianificati e mai avviati, o va ripulito il pregresso dalla console? Serve «Passa a un collega» dal telefono per i ticket creati (oggi lo fa solo l'admin)? (0000000) **aree**: merge della PR e prova in app (FV1 in Cantina, modalità «Aree» solo per admin); rivedere dalla mappa gli altri contorni (Ausiliari è in 5 pezzi; il muletto è in Ausiliari ma sta in magazzino, fuori da ogni area) e assegnare in Macchinari Infustatrice (cade in Confezionamento) e Piezometro, oggi senza area; l'elenco Macchine del telefono filtra per area col colore della mappa (v5.38): il "Reparto" a testo libero ("Esterna", "Filtrato", "KEG") resta solo come testo; (000000) **mappa**: eseguita la 069, far passare i tecnici davanti alle 29 posizioni stimate (punti tratteggiati) e confermarle o spostarle; decidere se la planimetria (oggi un asset pubblico del sito) deve stare in un bucket privato; la mappa dà dati veri per il §4 (gerarchia impianti): le "macchine" Sala cottura, Cantina, Linea Vapore, Impianto Antiincendio sono aree o reti, non macchine; (00000) **documenti in chiusura**: decidere se le fatture devono essere solo dell'admin (una riga, `canSeeInvoices`) o davvero riservate (bucket privato); se serve un campo costo in chiusura per il costo di manutenzione per macchina; (0000) **premi**: eseguita la 067, guardare il tab Saldi e fissare i prezzi sul guadagno vero (un operatore costante prende circa 40 ManuCoin al mese); decidere se i tecnici devono guadagnare anche altro oltre a "Mi è servita" e ai bonus (finora: premiare la qualità, non la compilazione) e se il wallet merita un tab suo nell'app operatore invece del Profilo; (000) **vocale**: con i tecnici, verificare su note reali che Scribe riconosca macchine e componenti; se sì, togliere le correzioni a mano in `lib/transcription.js` (`TRANSCRIPTION_CORRECTIONS`) che ormai servono solo al ripiego; (00) **modelli 5.5**: dopo qualche giorno confrontare costo, tempi e qualità delle risposte con i 4.x; se Sonnet è superficiale, `SONNET_EFFORT_DEFAULT` → `medium`; se Opus è lento, `OPUS_EFFORT_DEFAULT` → `low` (in `_shared/models.ts`); Haiku 4.5 resta per "Veloce"; (0) **email**: verificare sul pannello Resend piano e quota (100/giorno sul gratuito; un ticket non critico ora = 6 email, solo admin; stamattina 32 con 17 fornitori); decidere con gli admin se devono ricevere "Risolta" e "In attesa ricambi" anche dei ticket non loro; (a) **§D dello studio** — il vocale (`extract-ticket-fields`) estrae ancora `componente` come testo libero in `extra_data` senza match con `machine_components`: proporre il pezzo in revisione, mai assegnarlo in automatico; (b) **§E** — statistiche dal lato pezzo (MTBF del componente, filtro per componente nel tab Segnalazioni) e `spare_parts.component_id`, che esiste dalla 022 ed è inutilizzato; (c) **§4 — gerarchia impianti**: da decidere **sui dati** che A-C cominciano a produrre adesso, non prima; resta aperta la domanda se in stabilimento esistano impianti di servizio condivisi (centrale frigo, aria compressa, vapore), che non sono né componenti né figli; (d) creazione componenti: decisa admin-only il 28/8, **rivista nella v5.38** (tecnici e admin, revisione dopo); se i ticket "generici" restano la maggioranza, sospettare l'anagrafica incompleta prima della UI; (e) il reset globale in `styles/index.css` neutralizza le utility di padding/margin in tutta l'app (vedi Debito tecnico); (f) resta aperta la review trimestrale ROADMAP (era in agenda il **2/8**); (g) **push**: destinatari più ampi via trigger su `comments` (chi ha scritto in chat, partecipanti dell'intervento; oggi nota vocale e coda offline non avvisano) e riepilogo unico degli scaduti per persona; (h) **archivio**: ricambi strutturati in chiusura (chip dai ricambi richiesti sul ticket, va con §E) e ricerca lato server sull'indice FTS della 026 quando le concluse saranno migliaia.

---

## Session opener

All'inizio di ogni sessione di lavoro, primo prompt:

> Leggi `ROADMAP.md`, l'ultima nota in `journal/`, e la sezione "Current focus" qui sopra. Dimmi dove sono nella roadmap, cosa stavo per fare nella prossima sessione, e se vedi incoerenze tra i tre segnalamele.

Questa è l'ancora che ti riallinea anche dopo settimane di stop.

---

## Cos'è
PWA gestione manutenzione industriale. Operatori segnalano guasti, tecnici gestiscono interventi, admin monitorano KPI e pianificano manutenzione preventiva.

## Stack
- **Frontend**: React 19 + Vite 7 + Tailwind CSS 4 (plugin `@tailwindcss/vite`)
- **Backend**: Supabase (PostgreSQL + Auth + Realtime + Storage)
- **Deploy**: Vercel — **PWA**: Service Worker custom (`public/sw.js`)
- **UI**: Mobile-first, Lucide React icons, react-hot-toast, glass-morphism

## Comandi
```bash
npm run dev      # Dev server (porta 5173, host=true)
npm run build    # Build produzione — ESEGUI SEMPRE prima di push
npm run lint     # ESLint — deve passare senza errori
```
<!-- update quando PR 2 mergia: vitest aggiunto, test in src/lib/*.test.js -->
Non ci sono test. Non c'è Prettier. Tailwind v4 senza config file.

## Architettura
```
src/
├── components/         # Componenti per area (chat, layout, machines, media, messaging, reports, ui)
├── contexts/           # AuthContext, ThemeContext (React Context, NO Redux)
├── hooks/              # 13 custom hooks (useWallet, useKPIStats, usePWA, ...)
├── lib/
│   ├── supabase.js     # Facade DB: riesporta supabase + compone `db` dai moduli db/
│   ├── db/             # Moduli DB per dominio (auth, reports, machines, wallet, ...)
│   ├── constants.js    # ROLES, STATUS, SEVERITY, QUICK_TEMPLATES, formatDate, timeAgo
│   ├── theme.js        # Engine temi: 6 accent presets, dark/light/auto, 50+ CSS vars
│   └── notifPreferences.js  # Preferenze notifiche per ruolo con cache 60s
├── pages/
│   ├── admin/          # 10+ pagine (Dashboard, Reports, Machines, Leaderboard, Rewards...)
│   ├── manutech-v6/    # V6App: layout admin unico (industrial dark)
│   └── mobile/         # MobileDashboard, ProfilePage, WalletPage
├── styles/index.css    # Design system: CSS vars, animazioni, utility classes (750+ righe)
└── App.jsx             # Routing: admin→V6App, altri→MobileLayout, guest→GuestChatPage
```

## Ruoli e flusso
- **Operatore**: crea report (normali o quick) → `aperta`
- **Tecnico/Admin che crea un report**: ne è responsabile → `assegnata` a sé (o al collega/fornitore scelto), regola unica in `lib/assignment.js` (v5.37)
- **Admin**: assegna a tecnico → `assegnata`
- **Tecnico**: lavora → `in_lavorazione` → completa → `risolta`
- Stati: `aperta → assegnata → in_lavorazione → in_attesa_ricambi → risolta → chiuso`

## Convenzioni codice — SEGUILE SEMPRE
- **Lingua UI**: italiano — **Lingua codice**: inglese
- **Componenti**: funzioni React + hooks, MAI classi
- **Stili**: Tailwind inline + CSS variables (`var(--color-*)`) — MAI file CSS per componente
- **Stato**: React Context + useState — NO Redux/Zustand
- **Date**: `formatDate()` e `timeAgo()` da `constants.js`
- **Icone**: solo `lucide-react`
- **Toast**: `react-hot-toast` via `useToast()`
- **Import**: path relativi, no alias
- **Commit**: `vX.Y: Sprint N - Descrizione feature`
- **Eccezioni commit**: nel journal e nei doc di pianificazione (ROADMAP, PLAN) usa `journal: YYYY-MM` o `docs: <oggetto>` — non hanno sprint perché non sono codice di prodotto.

## Design System
- **Font**: Outfit (UI) + JetBrains Mono (numeri/codice)
- **Primary default**: `#7c6aff` — 6 preset accent configurabili via ThemeContext
- **Modalità**: dark-first, supporta light e auto
- **Pattern**: glass-morphism (`.glass`), card `border-radius: 16-24px`, `.press-scale` per tap
- **Componenti base** in `ui/index.jsx`: Badge, Button, Input, Select, Modal, Spinner, Skeleton
- **20+ animazioni** in `index.css` (fadeIn, slideUp, pulseRing, shimmer...)

## Supabase — Pattern critici
- **Demo mode**: OGNI funzione in `supabase.js` ha fallback localStorage. Rispetta sempre.
- **RLS**: tabelle usano `get_my_org_id()` e `get_my_role()` — funzioni `SECURITY DEFINER`
- **RPC**: per INSERT su tabelle RLS complesse, usa RPC (vedi `create_maintenance_plan`, `credit_tokens`)
- **org_id**: SEMPRE incluso nelle insert. Usa `getMyOrgId()` (cached, reset al logout)
- **Migration**: file numerati in `supabase/migrations/` — schema base in `supabase/schema.sql`

## Database — Tabelle
`users`, `machines`, `reports`, `maintenance_plans`, `maintenance_logs`, `activities`, `notifications`, `comments`, `conversations`, `direct_messages`, `dm_reads`, `push_subscriptions`, `token_config`, `token_transactions`, `reward_catalog`, `reward_redemptions`

## Gamification (v5.4-5.5)
- **Punteggio**: `useOperatorScore` — punti per report, foto, severità, quick, streak
- **Badge**: 16 achievement in 5 categorie — **Livelli**: Bronzo→Argento→Oro→Platino→Diamante
- **ManuCoin**: wallet token interno con catalogo premi riscattabili (`useWallet`)

## Errori da evitare
1. **NON dimenticare demo mode** — ogni funzione DB nuova DEVE avere fallback localStorage
2. **NON usare insert diretto** su tabelle RLS complesse — usa RPC `SECURITY DEFINER`
3. **NON aggiungere file CSS** — Tailwind inline + CSS vars esistenti
4. **NON importare librerie UI esterne** — usa `ui/index.jsx`
5. **NON usare Redux/Zustand** — Context + useState
6. **NON scrivere inglese nell'UI** — tutto italiano
7. **Build DEVE passare** prima di ogni push

## AI Strategy

ManuTech evolve verso un layer AI trasversale (Sonnet per analisi, rielaborazione, tracciabilità), non come singola feature. Vision formalizzata in `docs/decisions/ADR-010-ai-strategy-vision.md`.

**Principio fondante (vincolante):** l'AI esiste per tutelare e aiutare in primis l'operatore e il tecnico. Test obbligatorio per ogni feature: *"rende più facile/sicura/comoda la giornata di operatore o tecnico?"*. Se no, non si fa.

**Sequencing 4 layer:**
- L0 Fondamenta — in corso (ADR-007 org_id, ADR-008 Interventi v2, ADR-009 Agenda mobile)
- L1 AI applicata — autunno 2026 (riassunti on-demand, classificazione automatica, voice creation)
- L2 AI memoria operativa — Q4 2026 (RAG storico macchina, anomaly detection)
- L3 AI commerciale — 2027 (post multi-tenant, insights cross-cliente — subordinato a L1/L2)

**Anti-pattern vincolanti:** (1) mai implementare feature AI prima che Layer 0 sia stabile in produzione; (2) mai costruire feature AI per impressionare chi non userà mai il prodotto in fabbrica.

**Use cases osservati** (15/5/2026 dal confronto manutentore): voice creation intervento, riassunto storico macchina, classificazione segnalazioni, anomaly detection, estrazione info da chat realtime. Tutti con beneficiario operativo esplicito.

## Debito tecnico
- **Il reset in `styles/index.css` (`* { margin: 0; padding: 0 }`) è fuori da `@layer`**: in Tailwind v4 il CSS senza layer batte le utility, quindi `p-*`, `m-*`, `px-[4vw]`, `space-y-*` non producono nulla in nessuna schermata — sopravvive solo `gap-*`. Chi scrive spaziature nuove le metta inline (`style={{ padding }}`) o col suffisso `!` di Tailwind v4 (`p-5!`, come la scheda macchina in console dalla v5.45) finché il reset resta com'è. Sistemarlo è un intervento a sé: cambia la spaziatura di tutta l'app in un colpo.
- File della macchina (`machines.attachments`): `add`/`update`/`remove_machine_attachment` bloccano la riga (073), `toggle_machine_media_feature` (060) e `set_machine_attachment_component` (062) no; eliminare un file dalla scheda non lo toglie dallo storage (i PDF orfani erano 20, 35 MB, l'8/12)
- `getTrafficLight` (semaforo manutenzioni) ora vive in `lib/maintenanceStatus.js`, ma AdminDashboard e MachineDetailSheet ne tengono ancora una copia propria
- Query N+1 in AdminDashboard e AdminMaintenance
- Componenti grandi (600+ LOC): AdminMachines, AdminReports, AdminDashboard
- Zero test, zero accessibilità (aria-*)
- Error handling inconsistente (.catch silenti)
