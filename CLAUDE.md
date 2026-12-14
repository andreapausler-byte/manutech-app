# ManuTech — Claude Code Context

## Current focus

*Aggiorna queste 3 righe quando inizi una sessione di lavoro. Sono il "tu sei qui" del progetto. Si aggiornano spesso — anche più volte a settimana.*

- **Fase**: **Macchinari, Fase A: chiusura a pulsanti** (v5.49). Viene dal riepilogo macchinari del 10/12. Verifica e piano sono in `docs/proposals/2026-12-10-macchinari-gerarchia-e-chiusura.md`. Le fasi: A chiusura a pulsanti (causa, azione, ore) → B linee, codice macchina e criticità A/B/C (dopo il merge della PR aree) → C vista linea. Prima c'erano le macchine dal campo (v5.38-v5.47) e Claude che registra gli interventi dal server MCP (v5.48, PR #307 in `master`). Regola guida: interfaccia e logica semplici. Dettagli nel CHANGELOG.
- **Branch corrente**: `claude/wonderful-einstein-kcoxdc`, da `master` dopo la PR #307 (v5.48). Contiene due cose. Primo, la v5.49: il tecnico chiude con tre tocchi (causa, azione, ore), con la nota facoltativa; l'MTTR si misura sulle ore di lavoro; migration 074, più il file facoltativo con lo storico classificato (entrambi eseguiti il 10/12). Secondo, la sicurezza, nell'ordine 077 → 075 → 076 → 078, già eseguite sul database il 10/12. La 077: si entra solo su invito, perché prima «Crea una nuova organizzazione» rendeva chiunque admin di Birra Amarcord. La 075: policy per org su segnalazioni, chat, attività e notifiche. La 076: file del bucket `attachments`, nessuno cancella dall'API. La 078: la vista `reports_with_planning` con i permessi di chi legge.
- **Prossimo step**: (00000000000000) **MCP segnalazioni da email** (v5.53, branch `claude/beautiful-gates-q127o2`, ADR-014): merge e prova da claude.ai con il connettore email: «leggi le email di Proservice e aggiorna ManuTech» su un ticket vero dei gruppi frigo; controllare in app chat («✉️ Da email di …»), cronologia («via Claude») e che gli avvisi arrivino a chi è coinvolto e a nessun altro. Poi decidere se portare nell'app lo stesso giro di avvisi (oggi l'app avvisa solo chi l'ha aperta e chi l'ha in carico: vedi (g)) e se gli allegati delle email devono entrare nel ticket. (0000000000000) **sicurezza**: eseguite il 10/12 la 077, la 075, la 076 e la 078 (verifiche ok; il controllo di sicurezza di Supabase non segna più errori, restano solo avvisi); poi in Supabase → Authentication cancellare l'account senza profilo del 3/3 e guardare se «Confirm email» è attivo (se sì, l'invito si blocca dopo la conferma: va sistemato `acceptInvite` nell'app); rivedere gli 8 admin (6 non nati da invito) e decidere se nascondere «Crea una nuova organizzazione» finché il cliente è uno. Restano per dopo: `user_id` libero in chat e storico (si scrive a nome di un altro della stessa org), le RPC che cercano l'utente senza guardare lo stato, `signup-org` (pubblicata, ferma finché mancano le 032-035). (000000000000) **chiusura a pulsanti**: eseguiti il 10/12 la 074 e il file storico (198 chiusure con causa e azione «Dedotte dal testo», date delle segnalazioni intatte; MTTR 1,9 h); manca il merge della PR #309 (pubblica l'app, `mcp` e `extract-ticket-fields`). Dopo: una settimana di prova con i tecnici, poi i controlli. Le chiusure si fanno davvero in tre tocchi? Quante note restano vuote? L'avviso «stesso guasto entro 30 giorni» è utile o è rumore? In console, confermare o correggere i codici «Dedotte dal testo», a partire da «altro» (33). Prima della vista linea, ripulire i 42 ticket aperti vecchi (età media 76-192 giorni): la vista colora di rosso solo le alta/critica aperte o le macchine fuori servizio. **Fase B**: togliere l'area vuota «Linea Veloce» e rinominare «Confezionamento Veloce 1» in «Confezionamento» (l'area ha il suo contorno, si può fare); servono linee, un codice macchina senza prefisso di sito finché il sito resta uno, e la criticità A/B/C (oggi le 70 macchine sono tutte «media»). C'è anche un doppione da togliere, «FV 32 - 761hL». (00000000000) **MCP interventi**: in `master` (PR #307); poi registrare da Claude i 7 fogli Proservice del 9/12 sui tre gruppi frigo (FdL 482-488, PDF già caricati) e controllare in app scadenze e notifiche; decidere se spostare la logica di «Registra» in una RPC unica per app e MCP (proposta nella PR). (0000000000) **console Macchinari**: merge della PR e prova (3 file trascinati insieme entrano tutti); spostare nella cartella giusta i 2 file «Senza cartella» della Soffiante Keaser; completare le schede partendo da quelle a 0/5 (35 macchine su 60 senza nessun file, 0 schemi elettrici); poi, se serve, «Cosa manca» come tabella per tutto l'impianto e il report fotografico da esportare. (000000000) **macchine dal campo**: far passare un tecnico su 2-3 macchine vere (Kosme per prima: gruppi Sciacquatrice, Riempitrice, Tappatore corona); ristampare i QR dalla console (i vecchi, JSON, non si aprono con la fotocamera); caricare gli schemi elettrici dei quadri; guardare dopo una settimana quante righe finiscono in «Dal campo, da rivedere» e se l'avviso «Esiste già?» evita i doppioni. **Fase 3**: lettura AI della foto della targhetta in `nameplate` (edge function con output strutturato, domande sui dati incerti, confronto con la scheda esistente). Caso di prova: targhetta Kosme dell'8/12 (scheda corretta a mano: anno 2008, matricola FO 118501; foto della targhetta caricata l'8/12). **Fase 4**: documenti offline e «Chiedi alla macchina». (00000000) **oggi**: provarlo con i tecnici per una settimana. Domande: «I miei» con i ticket non assegnati è troppo affollato? Il pallino «in ritardo» spinge a chiudere i 14 interventi pianificati e mai avviati, o va ripulito il pregresso dalla console? Serve «Passa a un collega» dal telefono per i ticket creati (oggi lo fa solo l'admin)? (0000000) **aree**: merge della PR e prova in app (FV1 in Cantina, modalità «Aree» solo per admin); rivedere dalla mappa gli altri contorni (Ausiliari è in 5 pezzi; il muletto è in Ausiliari ma sta in magazzino, fuori da ogni area) e assegnare in Macchinari Infustatrice (cade in Confezionamento) e Piezometro, oggi senza area; l'elenco Macchine del telefono filtra per area col colore della mappa (v5.38): il "Reparto" a testo libero ("Esterna", "Filtrato", "KEG") resta solo come testo; (000000) **mappa**: eseguita la 069, far passare i tecnici davanti alle 29 posizioni stimate (punti tratteggiati) e confermarle o spostarle; decidere se la planimetria (oggi un asset pubblico del sito) deve stare in un bucket privato; la mappa dà dati veri per il §4 (gerarchia impianti): le "macchine" Sala cottura, Cantina, Linea Vapore, Impianto Antiincendio sono aree o reti, non macchine; (00000) **documenti in chiusura**: decidere se le fatture devono essere solo dell'admin (una riga, `canSeeInvoices`) o davvero riservate (bucket privato); se serve un campo costo in chiusura per il costo di manutenzione per macchina; (0000) **premi**: eseguita la 067, guardare il tab Saldi e fissare i prezzi sul guadagno vero (un operatore costante prende circa 40 ManuCoin al mese); decidere se i tecnici devono guadagnare anche altro oltre a "Mi è servita" e ai bonus (finora: premiare la qualità, non la compilazione) e se il wallet merita un tab suo nell'app operatore invece del Profilo; (000) **vocale**: con i tecnici, verificare su note reali che Scribe riconosca macchine e componenti; se sì, togliere le correzioni a mano in `lib/transcription.js` (`TRANSCRIPTION_CORRECTIONS`) che ormai servono solo al ripiego; (00) **modelli 5.5**: dopo qualche giorno confrontare costo, tempi e qualità delle risposte con i 4.x; se Sonnet è superficiale, `SONNET_EFFORT_DEFAULT` → `medium`; se Opus è lento, `OPUS_EFFORT_DEFAULT` → `low` (in `_shared/models.ts`); Haiku 4.5 resta per "Veloce"; (0) **email**: verificare sul pannello Resend piano e quota (100/giorno sul gratuito; un ticket non critico ora = 6 email, solo admin; stamattina 32 con 17 fornitori); decidere con gli admin se devono ricevere "Risolta" e "In attesa ricambi" anche dei ticket non loro; (a) **§D dello studio** — il vocale (`extract-ticket-fields`) estrae ancora `componente` come testo libero in `extra_data` senza match con `machine_components`: proporre il pezzo in revisione, mai assegnarlo in automatico; (b) **§E** — statistiche dal lato pezzo (MTBF del componente, filtro per componente nel tab Segnalazioni) e `spare_part_compatibility.component_id` (quali ricambi vanno su quale pezzo), che esiste dalla 022 ed è vuota (0 righe al 10/12; `spare_parts` non ha un `component_id`); (c) **§4 — gerarchia impianti**: da decidere **sui dati** che A-C cominciano a produrre adesso, non prima; resta aperta la domanda se in stabilimento esistano impianti di servizio condivisi (centrale frigo, aria compressa, vapore), che non sono né componenti né figli; (d) creazione componenti: decisa admin-only il 28/8, **rivista nella v5.38** (tecnici e admin, revisione dopo); se i ticket "generici" restano la maggioranza, sospettare l'anagrafica incompleta prima della UI; (e) il reset globale in `styles/index.css` neutralizza le utility di padding/margin in tutta l'app (vedi Debito tecnico); (f) resta aperta la review trimestrale ROADMAP (era in agenda il **2/8**); (g) **push**: destinatari più ampi via trigger su `comments` (chi ha scritto in chat, partecipanti dell'intervento; oggi nota vocale e coda offline non avvisano) e riepilogo unico degli scaduti per persona; (h) **archivio**: ricambi strutturati in chiusura (chip dai ricambi richiesti sul ticket, va con §E) e ricerca lato server sull'indice FTS della 026 quando le concluse saranno migliaia.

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
