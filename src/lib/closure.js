/**
 * Chiusura di una segnalazione — come è stata risolta.
 *
 * Unica porta di lettura dei dati di chiusura. Tutti i flussi che chiudono
 * (foglio mobile, modal admin, chiusura vocale) scrivono nelle colonne
 * `closure_*` di `reports` (migration 012/019), ma le schede li cercavano
 * in `extra_data.closure_*`, dove nessuno li scrive: il riquadro "Dati
 * chiusura" non compariva mai. Il fallback su `extra_data` resta per i
 * record demo/seed che li tengono lì.
 *
 * Le note aggiunte DOPO la chiusura ("si è ripresentato dopo 3 settimane",
 * il codice esatto del ricambio) vivono in `extra_data.closure_notes`:
 * [{ text, user_id, user_name, created_at }]. Sono la parte che più spesso
 * manca allo storico: chi chiude sa cosa ha fatto, non cosa succederà poi.
 *
 * I documenti dell'intervento (il foglio firmato della ditta, la fattura)
 * vivono accanto alle note, in `extra_data.closure_docs`:
 * [{ kind, type, url, name, user_id, user_name, created_at }]. Non in
 * `media`, che il resto dell'app tratta come foto da mostrare in griglia.
 */

import { isTerminalStatus, formatMonthYear } from './constants'
import { causeLabel, actionLabel, closureLine, detailText } from './closureCodes'

// Un ticket concluso resta tra i "Recenti" per un giorno — conferma visiva
// del lavoro appena fatto — poi scende in archivio.
export const ARCHIVE_WINDOW_HOURS = 24

const pick = (report, key) => {
  const v = report?.[key]
  if (v != null && v !== '') return v
  const x = report?.extra_data?.[key]
  return x != null && x !== '' ? x : null
}

export function getClosure(report) {
  const notes = report?.extra_data?.closure_notes
  const docs = report?.extra_data?.closure_docs
  return {
    // Foto del pezzo scattate in chiusura: vivono in `media` del ticket
    // con il flag `closure`, così il resto dell'app le vede come foto normali.
    photos: (report?.media || []).filter(m => m?.closure && m.type === 'photo'),
    hours: pick(report, 'closure_hours'),
    parts: pick(report, 'closure_parts'),
    rootCause: pick(report, 'closure_root_cause'),
    action: pick(report, 'closure_action'),
    // Pulsanti della chiusura (migration 074): vedi lib/closureCodes.js.
    causeCode: report?.closure_cause_code || null,
    actionCode: report?.closure_action_code || null,
    codesSource: report?.closure_codes_source || null,
    closedAt: report?.closed_at || null,
    notes: Array.isArray(notes) ? notes : [],
    docs: Array.isArray(docs) ? docs : [],
  }
}

export const hasClosureData = (c) =>
  c.hours != null || !!c.rootCause || !!c.action || !!c.parts || !!c.causeCode || !!c.actionCode

// Causa e azione come si leggono: il pulsante, più la nota se dice
// qualcosa in più («Usura — dei cuscinetti»). Sulle chiusure di prima
// della v5.49 resta il solo testo.
export const closureCauseText = (c) => closureLine(c.causeCode, c.rootCause, 'cause')
export const closureActionText = (c) => closureLine(c.actionCode, c.action, 'action')

// "Da completare": manca ciò che serve a chi troverà lo stesso guasto —
// cosa era (causa) e cosa è stato fatto (azione). Ricambi e pezzo no:
// spesso non ci sono davvero. Vale solo per 'risolta': 'chiuso' è per
// definizione un'archiviazione senza intervento.
export function isClosureIncomplete(report) {
  if (report?.status !== 'risolta') return false
  const c = getClosure(report)
  return !(c.rootCause || c.causeCode) || !(c.action || c.actionCode)
}

export const CLOSURE_OUTCOMES = {
  intervento:    { label: 'Risolta',          color: '#10b981' },
  da_completare: { label: 'Da completare',    color: '#f59e0b' },
  senza:         { label: 'Senza intervento', color: '#7d8a9c' },
}

// Esito per filtri ed etichette dell'archivio.
//   'intervento'    → risolta (o chiusa dopo essere stata risolta) con dati
//   'da_completare' → risolta ma senza causa o azione
//   'senza'         → chiusa senza intervento
export function closureOutcome(report) {
  if (isClosureIncomplete(report)) return 'da_completare'
  if (report?.status === 'risolta') return 'intervento'
  return hasClosureData(getClosure(report)) ? 'intervento' : 'senza'
}

// Quando la segnalazione è uscita dal lavoro. `closed_at` lo scrive solo la
// chiusura con intervento; 'chiuso' (archiviazione amministrativa) non lo
// valorizza — e se arriva dopo una risoluzione, il closed_at è quello
// vecchio. Lì vale l'ultimo aggiornamento.
export function closedAtOf(report) {
  if (report?.status !== 'chiuso' && report?.closed_at) return report.closed_at
  return report?.updated_at || report?.created_at || null
}

// Terminale e fuori dalla finestra recente → archivio. Conta la chiusura,
// non `updated_at`: un commento aggiunto dopo (trigger 050) non deve
// riportare tra i "Recenti" un ticket concluso da settimane.
export function isArchivedReport(report, nowMs) {
  if (!isTerminalStatus(report?.status)) return false
  const ts = new Date(closedAtOf(report)).getTime()
  if (!Number.isFinite(ts)) return true
  return nowMs - ts >= ARCHIVE_WINDOW_HOURS * 3600 * 1000
}

// Testo della chiusura per la ricerca client-side: "cuscinetto" deve
// trovare ogni volta che il cuscinetto è stato cambiato, non solo i ticket
// che lo nominano nel titolo. Anche "fattura" o il nome del file: chi cerca
// un documento non ricorda il ticket. Senza `viewer` (pagine admin) entrano
// tutti i documenti.
export function closureSearchText(report, viewer = null) {
  const c = getClosure(report)
  const docs = viewer ? visibleClosureDocs(c.docs, viewer) : c.docs
  return [
    causeLabel(c.causeCode), actionLabel(c.actionCode),
    c.rootCause, c.action, c.parts,
    ...c.notes.map(n => n?.text),
    ...docs.flatMap(d => [closureDocLabel(d.kind), d.name]),
  ]
    .filter(Boolean)
    .join(' ')
}

// Chiave mese di chiusura ("2026-09") e relativa etichetta ("Settembre 2026").
export function closureMonthKey(report) {
  const d = new Date(closedAtOf(report))
  if (Number.isNaN(d.getTime())) return 'senza-data'
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function closureMonthLabel(key) {
  if (key === 'senza-data') return 'Senza data'
  const [y, m] = key.split('-').map(Number)
  return formatMonthYear(new Date(y, m - 1, 1))
}

// Raggruppa per mese di chiusura, dal più recente.
export function groupByClosureMonth(reports) {
  const sorted = [...reports].sort(
    (a, b) => new Date(closedAtOf(b)) - new Date(closedAtOf(a))
  )
  const groups = []
  for (const r of sorted) {
    const key = closureMonthKey(r)
    const last = groups[groups.length - 1]
    if (last && last.key === key) last.list.push(r)
    else groups.push({ key, label: closureMonthLabel(key), list: [r] })
  }
  return groups
}

const clip = (s, n = 60) => {
  const t = String(s).replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

const show = (v) => (v == null || v === '' ? '—' : `«${clip(v)}»`)

// Cosa cambia tra la chiusura salvata e quella corretta, in righe leggibili
// per la cronologia. Niente sparisce in silenzio: la versione precedente
// resta scritta lì.
export function describeClosureChanges(report, next) {
  const prev = getClosure(report)
  const out = []
  const prevHours = prev.hours == null ? null : Number(prev.hours)
  const nextHours = next.closure_hours == null ? null : Number(next.closure_hours)
  if (prevHours !== nextHours) {
    out.push(`Ore: ${prevHours == null ? '—' : `${prevHours}h`} → ${nextHours == null ? '—' : `${nextHours}h`}`)
  }
  const codes = [
    ['causeCode', 'closure_cause_code', 'Causa', causeLabel],
    ['actionCode', 'closure_action_code', 'Azione', actionLabel],
  ]
  for (const [prevKey, nextKey, label, toLabel] of codes) {
    if (!(nextKey in next)) continue
    const a = prev[prevKey] || null
    const b = next[nextKey] || null
    if (a !== b) out.push(`${label}: ${toLabel(a) || '—'} → ${toLabel(b) || '—'}`)
  }
  // Le note si confrontano senza il nome del pulsante: passare da Usura a
  // Rottura riscrive anche il testo («Usura» → «Rottura»), ma in cronologia
  // basta la riga del codice.
  const nextCause = 'closure_cause_code' in next ? next.closure_cause_code : prev.causeCode
  const nextAction = 'closure_action_code' in next ? next.closure_action_code : prev.actionCode
  const fields = [
    ['Nota sulla causa', detailText(prev.rootCause, prev.causeCode, 'cause'), detailText(next.closure_root_cause, nextCause, 'cause')],
    ["Nota sull'azione", detailText(prev.action, prev.actionCode, 'action'), detailText(next.closure_action, nextAction, 'action')],
    ['Ricambi', (prev.parts || '').trim(), (next.closure_parts || '').trim()],
  ]
  for (const [label, a, b] of fields) {
    if (a !== b) out.push(`${label}: ${show(a)} → ${show(b)}`)
  }
  if ((report?.component_id || null) !== (next.component_id || null)) {
    out.push(`Pezzo: ${report?.component_name || 'generico'} → ${next.component_name || 'generico'}`)
  }
  return out
}

export function newClosureNote(user, text) {
  return {
    text: text.trim(),
    user_id: user?.id || null,
    user_name: user?.name || 'Utente',
    created_at: new Date().toISOString(),
  }
}

// ─── Documenti dell'intervento ──────────────────────────────

// Il foglio d'intervento è memoria tecnica: finisce anche nella cartella
// "Ditta Esterna" della macchina (e da lì nella biblioteca dell'assistente).
// La fattura è amministrazione: resta sul ticket e basta.
export const CLOSURE_DOC_KINDS = {
  foglio:  { label: "Foglio d'intervento", color: '#10b981' },
  fattura: { label: 'Fattura',             color: '#f59e0b' },
  altro:   { label: 'Altro documento',     color: '#7d8a9c' },
}

export const closureDocLabel = (kind) =>
  (CLOSURE_DOC_KINDS[kind] || CLOSURE_DOC_KINDS.altro).label

// Le fatture le vedono tecnici e admin, cioè chi integra le chiusure:
// a un operatore il costo della ditta esterna non serve per lavorare.
// È un filtro di interfaccia, non un controllo d'accesso: i file stanno
// nel bucket pubblico `attachments` come tutti gli altri allegati.
export const canSeeInvoices = (user) => user?.role === 'tecnico' || user?.role === 'admin'

export function visibleClosureDocs(docs, user) {
  return canSeeInvoices(user) ? docs : docs.filter(d => d?.kind !== 'fattura')
}

// Toglie un documento chi l'ha allegato, o un admin.
export const canRemoveClosureDoc = (doc, user) =>
  !!user && (user.role === 'admin' || (!!doc?.user_id && doc.user_id === user.id))

export function newClosureDoc(user, { kind, type, url, name }) {
  return {
    kind: CLOSURE_DOC_KINDS[kind] ? kind : 'altro',
    type: type === 'pdf' ? 'pdf' : 'photo',
    url,
    name: name || closureDocLabel(kind),
    user_id: user?.id || null,
    user_name: user?.name || 'Utente',
    created_at: new Date().toISOString(),
  }
}

// Riga di cronologia: «Foglio d'intervento: rapportino.pdf · Fattura».
// Il nome del file della fattura resta fuori: la cronologia la leggono
// anche gli operatori.
export function describeClosureDocs(docs) {
  return docs
    .map(d => d.kind === 'fattura' || !d.name
      ? closureDocLabel(d.kind)
      : `${closureDocLabel(d.kind)}: ${clip(d.name, 50)}`)
    .join(' · ')
}
