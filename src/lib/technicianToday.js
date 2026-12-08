/**
 * «Oggi» del tecnico — una lista sola, ordinata nel tempo.
 *
 * Mette insieme le tre cose che il tecnico deve avere sotto controllo e che
 * finora stavano in tre posti diversi (lista ticket, scheda di ogni
 * macchina, calendario): le segnalazioni nuove, le scadenze delle
 * manutenzioni programmate e gli interventi pianificati. Ogni voce finisce
 * in un gruppo:
 *
 *   now    In corso            il lavoro che ho avviato io
 *   new    Nuove segnalazioni  da prendere in carico / assegnate e non avviate
 *   late   In ritardo          piani scaduti, interventi mai avviati
 *   today  Oggi                interventi di oggi, piani che scadono oggi
 *   week   Prossimi 7 giorni   quello che arriva
 *
 * È la "vista temporale lista, non calendario" della ROADMAP (backlog del
 * 15/5). Funzioni pure: niente fetch, niente React.
 */

import { getTrafficLight } from './maintenanceStatus'
import { isTerminalStatus, formatTicketId, timeAgo } from './constants'

const DAY_MS = 24 * 60 * 60 * 1000
const WEEK_DAYS = 7
// Gli interventi rimasti "pianificati" più indietro di così non sono più
// ritardi da recuperare ma pulizia per l'admin: non affollano «Oggi».
export const LATE_INTERVENTIONS_LOOKBACK_DAYS = 60

const DOW = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab']
const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
const SEVERITY_RANK = { critica: 0, alta: 1, media: 2, bassa: 3 }
const SEVERITY_TONE = { critica: 'red', alta: 'amber', media: 'gray', bassa: 'gray' }
const SEVERITY_LABEL = { critica: 'Critica', alta: 'Alta', media: 'Media', bassa: 'Bassa' }

export function startOfDay(d = new Date()) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

// "gio 10 dic"
export function shortDay(d) {
  const x = new Date(d)
  return `${DOW[x.getDay()]} ${x.getDate()} ${MONTHS[x.getMonth()]}`
}

// "martedì 8 dicembre"
export function longDay(d = new Date()) {
  return new Date(d).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })
}

function hhmm(d) {
  const x = new Date(d)
  return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`
}

const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)

export const AGENDA_SECTIONS = ['now', 'new', 'late', 'today', 'week']

export function sectionMeta(key, now = new Date()) {
  const end = new Date(startOfDay(now).getTime() + WEEK_DAYS * DAY_MS)
  switch (key) {
    case 'now': return { title: 'In corso', sub: 'il lavoro che hai avviato' }
    case 'new': return { title: 'Nuove segnalazioni', sub: 'critiche in cima' }
    case 'late': return { title: 'In ritardo', sub: 'scadute o mai avviate', danger: true }
    case 'today': return { title: 'Oggi', sub: longDay(now) }
    case 'week': return { title: 'Prossimi 7 giorni', sub: `fino a ${shortDay(end)}` }
    default: return { title: key, sub: '' }
  }
}

// ── Segnalazioni ───────────────────────────────────────────────────────
function ticketItems(reports, userId) {
  const out = []
  for (const r of reports || []) {
    if (!r || isTerminalStatus(r.status)) continue
    const mineAssigned = r.assigned_to === userId
    const unassigned = !r.assigned_to && !r.assigned_to_name
    const who = unassigned
      ? 'Da assegnare'
      : mineAssigned
        ? (r.created_by === userId ? 'Tua: l\'hai creata tu' : 'Assegnata a te')
        : `Assegnata a ${r.assigned_to_name || 'un collega'}`
    const base = {
      kind: 'ticket', key: `t-${r.id}`, ref: r,
      title: r.title, machine: r.machine || r.component_name || null,
      meta: [timeAgo(r.created_at), formatTicketId(r)].filter(Boolean).join(' · '),
      who, severity: r.severity, reportId: r.id,
    }
    if (r.status === 'in_lavorazione' || r.status === 'in_attesa_ricambi') {
      // Il lavoro avviato dai colleghi non è roba mia da tenere d'occhio qui
      if (!mineAssigned) continue
      out.push({
        ...base, bucket: 'now', mine: true,
        badge: r.status === 'in_attesa_ricambi' ? 'Attesa ricambi' : 'In lavorazione',
        tone: r.status === 'in_attesa_ricambi' ? 'amber' : 'cyan',
        sort: -new Date(r.updated_at || r.created_at).getTime(),
        action: 'open',
      })
      continue
    }
    // aperta / assegnata: nuove, da prendere o da avviare
    out.push({
      ...base, bucket: 'new',
      mine: mineAssigned || unassigned,
      badge: SEVERITY_LABEL[r.severity] || 'Media',
      tone: SEVERITY_TONE[r.severity] || 'gray',
      sort: (SEVERITY_RANK[r.severity] ?? 2) * 1e13 - new Date(r.created_at).getTime(),
      action: unassigned ? 'take' : mineAssigned ? 'start' : null,
    })
  }
  return out
}

// ── Manutenzioni programmate ───────────────────────────────────────────
function maintenanceItems(plans, lastLogs, userId) {
  const out = []
  for (const p of plans || []) {
    if (!p || !p.frequency_days) continue
    const lastLog = lastLogs?.[p.id] || null
    const light = getTrafficLight(p, lastLog)
    const baseDate = lastLog?.performed_at || p.created_at
    const due = new Date(new Date(baseDate).getTime() + p.frequency_days * DAY_MS)
    const takenByMe = p.current_status === 'in_corso' && p.taken_by === userId
    const mine = p.assigned_to === userId || p.taken_by === userId || (!p.assigned_to && !p.taken_by)

    let bucket = null
    if (takenByMe) bucket = 'now'
    else if (light.daysLeft < 0) bucket = 'late'
    else if (light.daysLeft === 0) bucket = 'today'
    else if (light.daysLeft <= WEEK_DAYS) bucket = 'week'
    if (!bucket) continue

    const who = p.current_status === 'in_corso' && p.taken_by_name && !takenByMe
      ? `In corso: ${p.taken_by_name}`
      : p.assigned_to === userId
        ? 'Assegnata a te'
        : p.assigned_to_name || p.assigned_to
          ? `Assegnata a ${p.assigned_to_name || 'un collega'}`
          : 'Nessun assegnatario'

    out.push({
      kind: 'maint', key: `m-${p.id}`, ref: p, bucket, mine,
      title: p.name,
      machine: [p.machine?.name, p.component?.name].filter(Boolean).join(' · ') || null,
      meta: bucket === 'week'
        ? `scade ${shortDay(due)} · ogni ${p.frequency_days} g`
        : `ogni ${p.frequency_days} g`,
      badge: takenByMe ? 'In corso' : light.label,
      tone: takenByMe ? 'cyan' : bucket === 'late' ? 'red' : 'amber',
      who,
      sort: light.daysLeft,
      dayKey: bucket === 'week' ? startOfDay(due).getTime() : null,
      action: 'log',
    })
  }
  return out
}

// ── Interventi pianificati ─────────────────────────────────────────────
function interventionItems(interventions, participantIds, userId, now) {
  const out = []
  const today0 = startOfDay(now).getTime()
  const tomorrow0 = today0 + DAY_MS
  const weekEnd = today0 + (WEEK_DAYS + 1) * DAY_MS
  const lateFrom = today0 - LATE_INTERVENTIONS_LOOKBACK_DAYS * DAY_MS
  const parts = participantIds instanceof Set ? participantIds : new Set(participantIds || [])

  for (const i of interventions || []) {
    if (!i || ['bozza', 'completato', 'annullato'].includes(i.status)) continue
    const mine = i.assigned_to === userId || i.supervised_by === userId || parts.has(i.id)
    const linked = Array.isArray(i.linked_reports) ? i.linked_reports : []
    const resolving = linked.filter(l => l.resolves_report !== false)
    const reportId = resolving.length === 1 ? resolving[0].report_id : null

    const who = i.assigned_to_role === 'fornitore'
      ? `Ditta: ${i.assigned_to_name || 'esterna'}`
      : i.assigned_to === userId
        ? 'Assegnato a te'
        : i.supervised_by === userId
          ? 'Lo supervisioni tu'
          : parts.has(i.id)
            ? `Partecipi tu${i.assigned_to_name ? ` con ${i.assigned_to_name}` : ''}`
            : i.assigned_to_name || i.assigned_to
              ? `Assegnato a ${i.assigned_to_name || 'un collega'}`
              : 'Nessun assegnatario'

    const base = {
      kind: 'int', key: `i-${i.id}`, ref: i, mine,
      title: i.title, machine: i.machine_name || i.location || null,
      who, reportId,
    }

    if (i.status === 'in_corso') {
      if (!mine) continue
      out.push({
        ...base, bucket: 'now',
        meta: i.actual_start_at ? `avviato alle ${hhmm(i.actual_start_at)}` : 'avviato',
        badge: 'In corso', tone: 'cyan',
        sort: new Date(i.actual_start_at || i.scheduled_start_at || 0).getTime(),
        action: reportId ? 'open' : 'complete',
      })
      continue
    }

    // pianificato / confermato
    if (!i.scheduled_start_at) continue
    const start = new Date(i.scheduled_start_at).getTime()
    const range = i.scheduled_end_at
      ? `${hhmm(i.scheduled_start_at)} – ${hhmm(i.scheduled_end_at)}`
      : hhmm(i.scheduled_start_at)

    if (start < today0) {
      if (start < lateFrom) continue
      out.push({
        ...base, bucket: 'late',
        meta: `era previsto ${shortDay(start)}, ${hhmm(start)}`,
        badge: 'Mai avviato', tone: 'red', sort: start, action: 'start',
      })
    } else if (start < tomorrow0) {
      out.push({
        ...base, bucket: 'today', meta: range,
        badge: hhmm(start), tone: start < now.getTime() ? 'red' : 'amber',
        sort: start, action: 'start',
      })
    } else if (start < weekEnd) {
      out.push({
        ...base, bucket: 'week', meta: `${shortDay(start)}, ${range}`,
        badge: capitalize(shortDay(start).split(' ').slice(0, 2).join(' ')), tone: 'gray',
        sort: start, dayKey: startOfDay(start).getTime(), action: 'start',
      })
    }
  }
  return out
}

// Ordine dentro ogni gruppo. In «Prossimi 7 giorni» e «Oggi» comanda il
// tempo; a parità, prima le segnalazioni, poi gli interventi (hanno un'ora),
// poi le manutenzioni (hanno solo un giorno).
const KIND_RANK = { ticket: 0, int: 1, maint: 2 }

function compare(a, b) {
  if (a.bucket === 'week') {
    const da = a.dayKey ?? a.sort
    const db = b.dayKey ?? b.sort
    if (da !== db) return da - db
    if (a.kind !== b.kind) return KIND_RANK[a.kind] - KIND_RANK[b.kind]
    return a.sort - b.sort
  }
  if (a.bucket === 'late') {
    // Prima le manutenzioni più scadute, poi gli interventi più vecchi
    if (a.kind !== b.kind) return a.kind === 'maint' ? -1 : 1
    return a.sort - b.sort
  }
  if (a.bucket === 'today' && a.kind !== b.kind) return KIND_RANK[a.kind] - KIND_RANK[b.kind]
  return a.sort - b.sort
}

/**
 * Costruisce l'agenda.
 *   reports        segnalazioni (db.getReports)
 *   plans          piani con macchina (db.getAllMaintenancePlansWithMachine)
 *   lastLogs       { planId: ultimo log } (db.getLastLogPerPlan)
 *   interventions  interventi nella finestra (db.getInterventionsCalendar)
 *   participantIds id degli interventi dove l'utente è partecipante
 * Ritorna tutte le voci, con `mine` per il filtro «I miei / Tutto il
 * reparto». «I miei» comprende anche ciò che non è di nessuno: un ticket da
 * assegnare o un piano senza assegnatario riguarda chiunque passi di lì.
 */
export function buildAgenda({ reports, plans, lastLogs, interventions, participantIds, userId, now = new Date() }) {
  return [
    ...ticketItems(reports, userId),
    ...maintenanceItems(plans, lastLogs, userId),
    ...interventionItems(interventions, participantIds, userId, now),
  ]
}

// Raggruppa per sezione, nell'ordine di AGENDA_SECTIONS, saltando le vuote.
export function groupAgenda(items) {
  const by = {}
  for (const it of items) (by[it.bucket] ||= []).push(it)
  return AGENDA_SECTIONS
    .filter(k => by[k]?.length)
    .map(k => ({ key: k, items: by[k].sort(compare) }))
}

// Contatori in testa alla pagina e badge del tab.
export function agendaCounts(items) {
  const n = (fn) => items.filter(fn).length
  return {
    ticketsNew: n(i => i.kind === 'ticket' && i.bucket === 'new'),
    ticketsCritical: n(i => i.kind === 'ticket' && i.bucket === 'new' && i.severity === 'critica'),
    maintLate: n(i => i.kind === 'maint' && i.bucket === 'late'),
    maintSoon: n(i => i.kind === 'maint' && (i.bucket === 'today' || i.bucket === 'week')),
    intToday: n(i => i.kind === 'int' && i.bucket === 'today'),
    intLate: n(i => i.kind === 'int' && i.bucket === 'late'),
    late: n(i => i.bucket === 'late'),
  }
}
