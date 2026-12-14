# ADR-013 — ManuTech come server MCP

**Status**: Accepted · **Date**: 2026-12-08 · **Sprint target**: v5.43 · **Schema delta**: nessuno — una Edge Function nuova (`mcp`) e una pagina nuova nell'app (`/oauth/consent`)

## Context

L'anagrafica si riempie dal telefono, una macchina alla volta. Va bene per la manutenzione di tutti i giorni; non va bene quando arriva **una linea intera** (la linea lenta): decine di macchine, gruppi e pezzi, manuali in PDF del fornitore, piani di manutenzione da ricavare dai manuali. È lavoro da scrivania, e gran parte è copiare dati da un documento a un modulo.

Claude sa già leggere quei documenti. Gli manca un modo per scrivere in ManuTech, con le regole di ManuTech: l'MCP (Model Context Protocol) è lo standard con cui i client Claude (claude.ai, desktop, Claude Code, Cowork) si collegano a un servizio esterno.

## Decision drivers

- **Nessun permesso nuovo.** Le regole su chi vede e chi scrive stanno già nelle RLS e nei trigger (071). Un secondo sistema di permessi per l'MCP si disallineerebbe al primo cambio.
- **Ognuno col suo account.** Chi carica una macchina via Claude deve risultare l'autore, e finire nella stessa coda di revisione di quando lo fa dal telefono.
- **Il testo delle segnalazioni non deve guidare azioni.** Lo scrivono gli operatori: per un modello è testo esterno, quindi va trattato come tale.
- **Niente da mantenere a mano.** Nessun client id, nessuna chiave da distribuire.

## Decision

### 1. Edge Function `mcp`, con OAuth di Supabase Auth

La funzione usa il pattern ufficiale di Supabase per server MCP: `withOAuthProtectedResource()` pubblica i metadati di scoperta (RFC 9728) e risponde 401 con `WWW-Authenticate`; `withSupabase({ auth: 'user' })` verifica il token sulle chiavi pubbliche del progetto (JWKS) e dà un client Supabase **con il token dell'utente**. Ogni query passa dalle RLS come dall'app.

Il server di autorizzazione è Supabase Auth stesso (OAuth 2.1, registrazione dinamica dei client): il client Claude si registra da solo, l'utente entra con le sue credenziali ManuTech e approva in una pagina dell'app (`/oauth/consent`).

Scartato: una chiave API per org o per utente. Andrebbe creata, distribuita, ruotata e revocata a mano; e una chiave di servizio salterebbe le RLS, costringendo a riscrivere i permessi nella funzione.

### 2. Lettura tutta, scrittura solo anagrafica

- Lettura: macchine, scheda completa, pezzi, segnalazioni, scadenze, storico, documenti.
- Scrittura (tecnico e admin, controllo sul ruolo **e** RLS): macchine, dati di targa, gruppi e pezzi, piani di manutenzione, documenti. Passa dalle stesse RPC dell'app (`create_machine_component`, `create_maintenance_plan`, `add_machine_attachment`), così valgono gli stessi controlli (due livelli, pezzo della stessa macchina, cartelle ammesse).
- Segnalazioni in **sola lettura** (superato da v5.53: si aprono e si aggiornano, anche da email, con le regole di [ADR-014](ADR-014-mcp-segnalazioni-da-email.md)); **nessuna eliminazione**. Le eliminazioni restano nell'app, dove si vede cosa si sta togliendo.
- Gli strumenti di scrittura non vengono nemmeno registrati per un operatore: il modello non li vede.
- Doppioni: `create_machine` e `add_component` rifiutano un nome già presente (allo stesso livello) se non si chiede esplicitamente il contrario.

### 3. Documenti: tre strade per lo stesso caricamento

Un manuale può arrivare come link (Drive, sito del fornitore), come file allegato alla chat (base64, fino a 8 MB) o come file grande caricato direttamente su Storage con un URL firmato (fino a 50 MB). In tutti e tre i casi il file finisce nel bucket `attachments` e passa da `add_machine_attachment`, come dall'app. I link accettano solo `https` verso host pubblici (niente rete interna).

### 4. Stateless

Un `McpServer` nuovo per ogni richiesta (Streamable HTTP senza sessione): niente stato da tenere fra un'invocazione e l'altra di una Edge Function.

## Consequences

- Servono tre impostazioni dal pannello Supabase (server OAuth con percorso `/oauth/consent`, Site URL di produzione, chiave di firma asimmetrica). Senza, la funzione risponde 401 e l'app non cambia. Passi in [MCP-SERVER.md](../MCP-SERVER.md).
- Il server OAuth di Supabase è in beta: se cambia l'API di consenso, cambia `OAuthConsentPage.jsx`, non la funzione.
- Quello che un tecnico crea via Claude va in «Dal campo, da rivedere»: l'admin ha lo stesso controllo di oggi, anche su un caricamento di cinquanta pezzi.
- Un utente disabilitato viene rifiutato alla chiamata successiva (`resolve_my_profile`), anche con un token ancora valido.
