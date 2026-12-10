# src/lib/ — Core Logic

## supabase.js (facade) + db/ (moduli per dominio)
`supabase.js` è la facade pubblica: riesporta `supabase`, `isSupabaseConfigured`,
`DEMO_ORG_ID`, `ensureDefaultAdmin` e compone `db` dai moduli in `db/`.
**Non aggiungere metodi qui** — vai nel modulo del dominio giusto.

```
db/
├── _client.js       # supabase client + getMyOrgId + cache
├── _demoStore.js    # KEYS, getStore, setStore, demoToken, ensureDefaultAdmin
├── auth.js          # users, login, signup, inviti, sessione, suppliers, orgs
├── reports.js       # reports + comments
├── machines.js      # machines + areas + components
├── maintenance.js   # plans + logs + knowledge base
├── spareParts.js    # parts + orders + compatibility
├── storage.js       # uploadFile
├── activities.js    # activity log
├── notifications.js # notifications + push + prefs + assessments
├── guest.js         # guest tokens + chat senza login
├── messaging.js     # conversations + DM
└── wallet.js        # ManuCoin + rewards + redemptions
```

Ogni metodo ha DOPPIA implementazione:
```js
async getReports() {
  if (supabase) { /* query Supabase */ }
  // Demo fallback
  return getStore(KEYS.reports)
}
```
**REGOLA**: nuova funzione DB = DEVI aggiungere entrambi i path.

### Pattern RPC per INSERT sicure
Per tabelle con RLS complessa (maintenance_plans, token_transactions):
```js
const { data, error } = await supabase.rpc('nome_funzione', { params })
if (!error && data) return data
// Fallback insert diretto se RPC non deployata
```

### Cache org_id
`getMyOrgId()` (in `db/_client.js`) è cached. Si resetta al logout via
`onAuthStateChange`. Per reset manuale dopo signup: `resetOrgIdCache()`.

### Aggiungere un nuovo metodo
1. Apri il modulo di dominio (es. `db/reports.js`)
2. Aggiungi il metodo all'oggetto esportato (es. `reports`)
3. Niente da modificare in `supabase.js` — il facade lo espone già via spread

## plantMap/
Mappa impianto. `index.js` è leggero (menu e liste lo importano): quale org ha
una planimetria (`hasPlantMap`), `MAP_CONF` (da dove viene un punto, e se è una
stima), `machineMapPosition(machine)` per leggere `machines.map_position`,
`mapStatus` per il colore del punto. La geometria vera (tasselli del disegno,
locali, linea lenta Beertec) è in `amarcord.js`, caricata solo dalla mappa via
`plants.js`. Le coordinate sono mm del disegno DWG.
Scrivere un punto: SEMPRE `db.setMachineMapPosition` (RPC della 069, admin e tecnici).

`areas.js`: il contorno delle aree è un dato dell'area (`areas.map_shape`,
migration 070). `buildMapAreas(plant, areas)` dà le aree pronte per la mappa;
i contorni di `amarcord.js` sono solo il ripiego per nome quando un'area non ne
ha uno suo. `AREA_MAP_COLORS` è la tavolozza unica di mappa e Macchinari
(`areaMapColor` dà la variante per il tema chiaro). Scrivere un contorno:
`saveArea` di `usePlantMapData` (update diretto, admin-only per RLS della 023).

## machineOrder.js
Ordine dei macchinari negli elenchi: `sortMachines(list)` (ordine dell'ufficio,
con le serie numerate come FV 1 … FV 35 una dopo l'altra) e
`compareMachineNames` per gli ordinamenti per nome (FV 2 prima di FV 10).
Mai ordinare le macchine con `sort_order` o `localeCompare` a mano.

## constants.js
Enum condivisi: `ROLES`, `STATUS`, `SEVERITY`, `REPORT_TYPES`, `QUICK_TEMPLATES`.
Helper: `formatDate(dateStr)`, `timeAgo(dateStr)`, e per le colonne strette `formatDay` (solo giorno) e `formatTime` (solo ora) — usali sempre, mai formattare date manualmente.

## theme.js
`makeTheme(mode, accent)` genera 50+ CSS vars. `applyTheme()` le inietta in `:root`.
6 accent preset. NON hardcodare colori — usa `var(--color-*)`.

## push.js
Iscrizione Web Push del telefono. La chiave VAPID pubblica si chiede al server
(`getServerVapidKey`, GET su `send-push-notification`), MAI solo dalla build:
`ensurePushSubscription` rifà l'iscrizione se è stata fatta con un'altra chiave.

## notifPreferences.js
Cache in-memory con TTL 60s. `shouldShowNotification()` per check async, `shouldShowNotificationSync()` per sync.
