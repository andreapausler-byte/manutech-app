/**
 * Chiusura a pulsanti (v5.49, migration 074) — causa, azione, ore.
 *
 * Il tecnico chiude con tre tocchi: cosa era (causa), cosa ha fatto
 * (azione), quanto ci ha messo (ore). Niente da scrivere: la nota è
 * facoltativa, dettata o scritta. I pulsanti finiscono in
 * `reports.closure_cause_code` e `closure_action_code`; da lì l'admin
 * conta i guasti per causa e per macchina senza leggere testo libero.
 *
 * I testi restano: `closure_root_cause` e `closure_action` li leggono la
 * ricerca, i "casi simili", l'assistente e la biblioteca della macchina.
 * Se il tecnico non scrive niente, ci finisce il nome del pulsante
 * («Usura», «Sostituito»): è quello che già scrivevano a mano nel 40-50%
 * dei casi, quindi chi legge quei campi non vede differenze. Se scrive o
 * detta una nota, ci finisce la nota. Vedi `closureTextsForSave`.
 *
 * Le norme restano sotto il cofano: `iso14224` è il riferimento indicativo
 * per l'admin (ISO 14224:2016, Annex B — meccanismo di guasto, causa,
 * attività di manutenzione), mai mostrato al tecnico.
 *
 * I codici sono anche nei CHECK della migration 074: aggiungerne uno vuol
 * dire aggiornare entrambi.
 */

export const CLOSURE_CAUSES = [
  { code: 'usura',       label: 'Usura',              hint: 'Consumato dal lavoro e dal tempo', color: '#f59e0b', iso14224: 'B.2 2.4 Wear · B.3 3.4 Expected wear and tear' },
  { code: 'rottura',     label: 'Rottura',            hint: 'Rotto, piegato, scoppiato',        color: '#ef4444', iso14224: 'B.2 2.5 Breakage' },
  { code: 'elettrico',   label: 'Elettrico / sensore', hint: 'Fusibile, cavo, sensore, PLC',    color: '#eab308', iso14224: 'B.2 4.0 Electrical failure · 3.0 Instrument failure' },
  { code: 'regolazione', label: 'Regolazione',        hint: 'Spostato, starato, allentato',     color: '#06b6d4', iso14224: 'B.2 1.3 Clearance/alignment failure · 3.4 Out of adjustment' },
  { code: 'errore_uso',  label: "Errore d'uso",       hint: 'Usata nel modo sbagliato',         color: '#a855f7', iso14224: 'B.3 3.2 Operating error' },
  { code: 'altro',       label: 'Altro',              hint: '',                                 color: '#7d8a9c', iso14224: 'B.2 6.6 Other' },
]

export const CLOSURE_ACTIONS = [
  { code: 'sostituito',   label: 'Sostituito',   color: '#10b981', iso14224: 'B.5 1 Replace' },
  { code: 'riparato',     label: 'Riparato',     color: '#22c55e', iso14224: 'B.5 2 Repair' },
  { code: 'regolato',     label: 'Regolato',     color: '#06b6d4', iso14224: 'B.5 4 Adjust' },
  { code: 'pulito',       label: 'Pulito',       color: '#38bdf8', iso14224: 'B.5 7 Service' },
  { code: 'ripristinato', label: 'Ripristinato', color: '#8b5cf6', iso14224: 'B.5 12 Other (reset)' },
  { code: 'altro',        label: 'Altro',        color: '#7d8a9c', iso14224: 'B.5 12 Other' },
]

// Ore di lavoro: un tocco copre più del 90% delle chiusure (storico al
// 10/12/2026: 43% entro mezz'ora, 70% entro un'ora). «Altro» apre il numero.
export const CLOSURE_HOURS = [
  { value: 0.5, label: '30′' },
  { value: 1,   label: '1h' },
  { value: 2,   label: '2h' },
  { value: 4,   label: '4h' },
]

// Da dove vengono i codici di una chiusura.
//   manuale — scelti a mano dal tecnico o dall'admin
//   vocale  — proposti dalla chiusura vocale e confermati
//   storico — dedotti dopo, dal testo di una chiusura vecchia: da rivedere
export const CLOSURE_CODE_SOURCES = {
  manuale: 'Scelti a mano',
  vocale:  'Dal vocale, confermati',
  storico: 'Dedotti dal testo',
}

const byCode = (list) => Object.fromEntries(list.map(x => [x.code, x]))
const CAUSE_BY_CODE = byCode(CLOSURE_CAUSES)
const ACTION_BY_CODE = byCode(CLOSURE_ACTIONS)

export const isCauseCode = (code) => !!CAUSE_BY_CODE[code]
export const isActionCode = (code) => !!ACTION_BY_CODE[code]
export const causeInfo = (code) => CAUSE_BY_CODE[code] || null
export const actionInfo = (code) => ACTION_BY_CODE[code] || null
export const causeLabel = (code) => CAUSE_BY_CODE[code]?.label || null
export const actionLabel = (code) => ACTION_BY_CODE[code]?.label || null

const norm = (s) => String(s || '').trim().toLowerCase()

/**
 * Il testo da mostrare accanto al codice: solo se dice qualcosa in più del
 * nome del pulsante. «Usura» con codice usura → ''; «Usura dei cuscinetti»
 * → resta.
 */
export function detailText(text, code, kind = 'cause') {
  const t = String(text || '').trim()
  if (!t) return ''
  const label = kind === 'cause' ? causeLabel(code) : actionLabel(code)
  return label && norm(label) === norm(t) ? '' : t
}

/**
 * Testi da salvare insieme ai codici: la nota se c'è, altrimenti il nome
 * del pulsante. Così ricerca, "casi simili" e assistente continuano a
 * trovare qualcosa da leggere anche quando il tecnico non scrive.
 */
export function closureTextsForSave({ causeCode, actionCode, causeText = '', actionText = '' }) {
  return {
    closure_root_cause: String(causeText || '').trim() || causeLabel(causeCode) || null,
    closure_action: String(actionText || '').trim() || actionLabel(actionCode) || null,
  }
}

/** «Usura — dei cuscinetti del riduttore», «Usura», o il solo testo. */
export function closureLine(code, text, kind = 'cause') {
  const label = kind === 'cause' ? causeLabel(code) : actionLabel(code)
  const detail = detailText(text, code, kind)
  if (label && detail) return `${label} — ${detail}`
  return label || String(text || '').trim() || ''
}

/** Una riga per la cronologia: «Usura · Sostituito · 2h». */
export function closureSummary({ closure_cause_code, closure_action_code, closure_hours, closure_root_cause } = {}) {
  const parts = [
    causeLabel(closure_cause_code) || (closure_root_cause ? `Causa: ${closure_root_cause}` : null),
    actionLabel(closure_action_code),
    closure_hours != null && closure_hours !== '' ? `${closure_hours}h` : null,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

/** Il pulsante delle ore che corrisponde a un valore, o null («Altro»). */
export function hoursChip(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return CLOSURE_HOURS.find(h => h.value === n) || null
}

// ─── Proposta dei pulsanti da un testo dettato ───────────────
// Regole in ordine: vince la prima che trova qualcosa. Servono a
// preselezionare i pulsanti quando il tecnico detta la nota; lui conferma
// o cambia con un tocco. Non assegnano mai un codice senza che il tecnico
// lo veda.
// L'ordine conta: «il sensore si è spostato» è una regolazione, «cavo
// rotto» una rottura, «usura del cavo» un'usura. Elettrico per ultimo,
// perché un sensore nominato non vuol dire un guasto elettrico.
const CAUSE_RULES = [
  ['errore_uso',  /(errore (dell'|di |d')?(operator|uso|utilizzo|manovra)|usat[ao] male|manovra sbagliata|distrazion|urtat[ao] (con|dal) (muletto|transpallet))/i],
  ['rottura',     /(rott[oaie]|rottura|spezzat|crepat|cricc|scoppiat|piegat|tranciat|strappat|bucat)/i],
  ['usura',       /(usur|consumat|logor|invecchiat|fine vita|anni di servizio|degradat|corros|ossidat|incrostat)/i],
  ['regolazione', /(regolazion|regolat|starat|taratur|spostat|allentat|disallineat|allineament|fuori posizione|messa a punto|fuori registro)/i],
  ['elettrico',   /(elettric|sensor|fusibil|plc|inverter|magnetotermic|salvavita|differenzial|cortocircuit|scheda elettronica|encoder|fotocellul|finecorsa|teleruttor|bruciat|cavo|cavi)/i],
]

const ACTION_RULES = [
  ['sostituito',   /(sostitu|cambiat|montat[oaie] (un[oa]? )?nuov|messo (un[oa]? )?nuov|rimpiazzat)/i],
  ['ripristinato', /(riavvi|riacces|riaccend|spento e (ri)?acceso|reset|resettat|ripristin|riarmat|riarmo)/i],
  ['pulito',       /(pulit|pulizia|lavat|sgrassat|soffiat|disincrostat|sturat)/i],
  ['regolato',     /(regolat|tarat|ritarat|registrat|rimess[oa] in posizione|allineat|serrat)/i],
  ['riparato',     /(riparat|riparazion|saldat|aggiustat|rifatt|ricostruit)/i],
]

function firstMatch(rules, text) {
  const t = String(text || '')
  if (!t.trim()) return null
  for (const [code, re] of rules) if (re.test(t)) return code
  return null
}

/** { cause, action } proposti da un testo libero, o null se non si capisce. */
export function suggestClosureCodes(causeText = '', actionText = '') {
  const all = `${causeText} ${actionText}`
  return {
    cause: firstMatch(CAUSE_RULES, causeText) || firstMatch(CAUSE_RULES, all),
    action: firstMatch(ACTION_RULES, actionText) || firstMatch(ACTION_RULES, all),
  }
}

// ─── Quando chiedere una riga di analisi in più ──────────────
// Solo in due casi: la macchina è critica (classe A, oggi `criticality =
// 'alta'`), o lo stesso guasto si ripete sulla stessa macchina entro
// REPEAT_WINDOW_DAYS. «Stesso guasto» = stessa causa e, se entrambe le
// chiusure nominano un pezzo, stesso pezzo. Mai sul testo.
export const REPEAT_WINDOW_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * La chiusura precedente con lo stesso guasto, o null.
 * `recentClosures`: chiusure della stessa macchina (id, closed_at,
 * closure_cause_code, component_id, display_id, title).
 */
export function findRepeatedFailure({ reportId, causeCode, componentId = null, recentClosures = [], now = Date.now() }) {
  if (!causeCode || causeCode === 'altro') return null
  const from = now - REPEAT_WINDOW_DAYS * DAY_MS
  return recentClosures
    .filter(r => r && r.id !== reportId && r.closure_cause_code === causeCode)
    .filter(r => {
      const t = new Date(r.closed_at).getTime()
      return Number.isFinite(t) && t >= from && t <= now
    })
    .filter(r => !(componentId && r.component_id && r.component_id !== componentId))
    .sort((a, b) => new Date(b.closed_at) - new Date(a.closed_at))[0] || null
}

/**
 * Perché serve la riga di analisi, o null se non serve.
 * { kind: 'critical' | 'repeat', title, placeholder, previous? }
 */
export function analysisRequirement({ machine = null, repeat = null }) {
  if (repeat) {
    return {
      kind: 'repeat',
      title: 'Si è già rotto per la stessa causa',
      placeholder: 'Perché si ripete? Una riga basta, anche dettata',
      previous: repeat,
    }
  }
  if (machine?.criticality === 'alta') {
    return {
      kind: 'critical',
      title: 'Macchina critica',
      placeholder: 'Perché è successo? Una riga basta, anche dettata',
    }
  }
  return null
}

/** Stato del modulo a pulsanti: cosa manca per poter confermare. */
export function closureFormMissing({ causeCode, actionCode, hours, requireHours = true, analysis = null, causeText = '' }) {
  const missing = []
  if (!isCauseCode(causeCode)) missing.push('la causa')
  if (!isActionCode(actionCode)) missing.push("l'azione")
  if (requireHours) {
    const n = Number(hours)
    if (hours === '' || hours == null || !Number.isFinite(n) || n <= 0) missing.push('le ore')
  }
  if (analysis && !String(causeText || '').trim()) missing.push('una riga sul perché')
  return missing
}
