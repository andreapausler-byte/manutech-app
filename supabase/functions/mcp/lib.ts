/**
 * MCP ManuTech — funzioni pure (niente rete, niente DB): si provano con
 * `deno test` senza Supabase.
 */

import { planDueDays, romeDay } from '../_shared/planDue.ts'

// Le cartelle documenti: stessa whitelist di `add_machine_attachment` (071)
// e stesse etichette di src/lib/machineDocCategories.js.
export const DOC_CATEGORIES = {
  foto: 'Galleria Foto',
  scheda_tecnica: 'Schede Tecniche',
  schema_elettrico: 'Schemi Elettrici',
  manuale_uso: "Istruzioni d'Uso",
  manuale_manutenzione: 'Manutenzione',
  intervento_esterno: 'Ditta Esterna',
  contratto_manutenzione: 'Contratti Manut.',
  certificato: 'Certificati',
} as const
export type DocCategory = keyof typeof DOC_CATEGORIES
export const DOC_CATEGORY_IDS = Object.keys(DOC_CATEGORIES) as [DocCategory, ...DocCategory[]]

export const REPORT_STATUSES = [
  'aperta', 'assegnata', 'in_lavorazione', 'in_attesa_ricambi', 'risolta', 'chiuso',
] as const
export const OPEN_STATUSES = ['aperta', 'assegnata', 'in_lavorazione', 'in_attesa_ricambi']

/**
 * Testo libero dentro un filtro PostgREST `or=(...)`: virgole, parentesi,
 * asterischi e percentuali ne romperebbero la sintassi o farebbero da
 * jolly. Restano lettere, cifre, spazi e la punteggiatura innocua.
 */
export function sanitizeSearch(q: string | undefined | null): string {
  return (q || '').replace(/[,()*%\\"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}

export const isUuid = (s: unknown): boolean =>
  typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)

/**
 * Semaforo di un piano: la stessa regola di src/lib/maintenanceStatus.js
 * (rosso se scaduto o scade oggi, ambra nell'ultima settimana), in giorni
 * di calendario italiani (`_shared/planDue.ts`, migration 072).
 */
export function planDue(
  plan: { frequency_days: number; created_at: string },
  lastDoneAt: string | null,
  now: Date = new Date(),
) {
  const { daysLeft, dueDate } = planDueDays(lastDoneAt || plan.created_at, plan.frequency_days, now)
  const status = daysLeft <= 0 ? 'scaduta' : daysLeft <= 7 ? 'in_scadenza' : 'in_regola'
  const label = daysLeft < 0 ? `Scaduta da ${-daysLeft} g`
    : daysLeft === 0 ? 'Scade oggi'
    : `Scade tra ${daysLeft} g`
  return { due_date: dueDate, days_left: daysLeft, status, label }
}

type Comp = { id: string; parent_id: string | null; name: string; [k: string]: unknown }

/** Gruppi e pezzi (due livelli, 071) come albero: i gruppi in cima. */
export function componentTree<T extends Comp>(items: T[]): (T & { pezzi?: T[] })[] {
  const byParent = new Map<string, T[]>()
  for (const c of items) {
    if (!c.parent_id) continue
    const list = byParent.get(c.parent_id) || []
    list.push(c)
    byParent.set(c.parent_id, list)
  }
  const ids = new Set(items.map(c => c.id))
  return items
    // Un pezzo il cui gruppo non si vede (eliminato) torna in cima
    .filter(c => !c.parent_id || !ids.has(c.parent_id))
    .map(c => {
      const kids = byParent.get(c.id)
      return kids?.length ? { ...c, pezzi: kids } : c
    })
}

/** I dati di targa nel formato di src/lib/nameplate.js, scritti da Claude. */
export function nameplateFromText(
  previous: Record<string, unknown> | null,
  text: string,
  user: { id: string; name: string },
): Record<string, unknown> | null {
  const clean = text.trim()
  const rest = { ...(previous || {}) }
  delete rest.text
  if (!clean) {
    const hasOther = (rest.fields && Object.keys(rest.fields as object).length > 0) || rest.photo_url
    return hasOther ? { ...rest, updated_at: new Date().toISOString() } : null
  }
  return {
    ...rest,
    text: clean,
    // 'ai': non l'ha scritta una persona. L'app la tratta come la lettura
    // della targhetta dalla foto e la lascia modificare a mano.
    source: 'ai',
    via: 'mcp',
    updated_at: new Date().toISOString(),
    updated_by: user.id,
    updated_by_name: user.name,
  }
}

/** Tipo di allegato accettato da `add_machine_attachment` dal MIME. */
export function attachmentType(mime: string, fileName = ''): 'pdf' | 'image' | 'video' | null {
  const m = (mime || '').toLowerCase()
  if (m === 'application/pdf' || /\.pdf$/i.test(fileName)) return 'pdf'
  if (m.startsWith('image/') || /\.(jpe?g|png|webp|heic|gif)$/i.test(fileName)) return 'image'
  if (m.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(fileName)) return 'video'
  return null
}

/** Nome file sicuro per lo Storage: niente cartelle, niente caratteri strani. */
export function safeFileName(name: string): string {
  const base = (name || 'documento').split(/[\\/]/).pop() || 'documento'
  return base.normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '_').slice(0, 100) || 'documento'
}

/**
 * Un URL da cui scaricare un documento: solo https, niente indirizzi
 * locali o di rete interna (la funzione gira nell'infrastruttura Supabase).
 */
export function checkDownloadUrl(raw: string): URL {
  let u: URL
  try { u = new URL(raw) } catch { throw new Error('URL non valido') }
  if (u.protocol !== 'https:') throw new Error('Serve un link https')
  const h = u.hostname.toLowerCase()
  if (
    h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') ||
    /^(127|10|0)\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /^169\.254\./.test(h) || h === '[::1]' || /^\[f[cd]/i.test(h) || /^\d+$/.test(h)
  ) throw new Error('Indirizzo non ammesso')
  return u
}

/**
 * Link di condivisione Google Drive → link di download diretto.
 * `drive.google.com/file/d/<id>/view` → `drive.google.com/uc?export=download&id=<id>`.
 */
export function directDownloadUrl(u: URL): URL {
  if (u.hostname === 'drive.google.com') {
    const m = u.pathname.match(/\/file\/d\/([\w-]+)/)
    const id = m?.[1] || u.searchParams.get('id')
    if (id) return new URL(`https://drive.google.com/uc?export=download&id=${id}`)
  }
  return u
}

/** Taglia i testi lunghi nei risultati: il modello non ha bisogno di tutto. */
export const clip = (s: unknown, n = 400): string | null => {
  if (typeof s !== 'string' || !s) return null
  return s.length > n ? s.slice(0, n) + '…' : s
}

/** Toglie le chiavi vuote: risultati più corti, stesse informazioni. */
export function compact<T extends Record<string, unknown>>(o: T): Partial<T> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(o)) {
    if (v === null || v === undefined || v === '') continue
    if (Array.isArray(v) && v.length === 0) continue
    out[k] = v
  }
  return out as Partial<T>
}

// ── Interventi registrati (log_maintenance) ──────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000

const ROME_CLOCK = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Rome', hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
})

/** Minuti tra l'ora italiana e UTC in un istante: 60 d'inverno, 120 d'estate. */
function romeOffsetMinutes(at: number): number {
  const p = Object.fromEntries(ROME_CLOCK.formatToParts(new Date(at)).map(x => [x.type, Number(x.value)]))
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return Math.round((wall - Math.floor(at / 1000) * 1000) / 60000)
}

/** Un'ora dell'orologio italiano (giorno, ore, minuti) come istante. */
export function romeTime(y: number, month: number, d: number, h = 0, mi = 0, s = 0): Date {
  const wall = Date.UTC(y, month - 1, d, h, mi, s)
  // Seconda passata: vicino al cambio d'ora l'offset giusto è quello del risultato.
  const first = wall - romeOffsetMinutes(wall) * 60000
  return new Date(wall - romeOffsetMinutes(first) * 60000)
}

/** Il giorno italiano di un istante, AAAA-MM-GG. */
export function romeDate(at: string | number | Date): string {
  return new Date(romeDay(at) * DAY_MS).toISOString().slice(0, 10)
}

/** Inizio e fine (esclusa) del giorno italiano di un istante, in ISO: per cercare gli interventi di quel giorno. */
export function romeDayBounds(at: string | number | Date): { day: string; start: string; end: string } {
  const day = romeDay(at)
  const d0 = new Date(day * DAY_MS)
  const d1 = new Date((day + 1) * DAY_MS)
  return {
    day: d0.toISOString().slice(0, 10),
    start: romeTime(d0.getUTCFullYear(), d0.getUTCMonth() + 1, d0.getUTCDate()).toISOString(),
    end: romeTime(d1.getUTCFullYear(), d1.getUTCMonth() + 1, d1.getUTCDate()).toISOString(),
  }
}

/** 2026-12-09 → 09/12/2026 */
export const italianDate = (day: string): string => day.split('-').reverse().join('/')

function checkCalendarDate(y: number, m: number, d: number, raw: string) {
  const t = new Date(Date.UTC(y, m - 1, d))
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) {
    throw new Error(`Data inesistente: «${raw}»`)
  }
}

const FUTURE_TOLERANCE_MS = 5 * 60 * 1000 // orologi non allineati

/**
 * Quando è stato fatto un intervento.
 *  - vuoto: adesso, come «Registra» nell'app;
 *  - «2026-12-09»: a mezzogiorno italiano, così in UTC non slitta al giorno
 *    prima (né dopo); se è oggi e mezzogiorno non è ancora arrivato, adesso;
 *  - «2026-12-09T08:30» o «2026-12-09 08:30», senza fuso: ora italiana;
 *  - con «Z» o «+01:00»: così com'è.
 * Si registrano solo interventi già fatti: niente date future.
 */
export function parsePerformedAt(input: string | null | undefined, now: Date = new Date()): Date {
  const raw = (input || '').trim()
  if (!raw) return new Date(now)
  let at: Date
  const day = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const local = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/)
  if (day) {
    const [y, m, d] = day.slice(1).map(Number)
    checkCalendarDate(y, m, d, raw)
    at = romeTime(y, m, d, 12)
    if (romeDay(at) === romeDay(now) && at.getTime() > now.getTime()) at = new Date(now)
  } else if (local) {
    const [y, m, d, h, mi, s] = local.slice(1).map(v => Number(v || 0))
    checkCalendarDate(y, m, d, raw)
    if (h > 23 || mi > 59 || s > 59) throw new Error(`Ora non valida: «${raw}»`)
    at = romeTime(y, m, d, h, mi, s)
  } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
    at = new Date(raw)
  } else {
    throw new Error(`Data non valida «${raw}»: usa AAAA-MM-GG (es. 2026-12-09) o AAAA-MM-GGThh:mm`)
  }
  if (Number.isNaN(at.getTime())) throw new Error(`Data non valida: «${raw}»`)
  if (at.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) {
    throw new Error(`«${raw}» è nel futuro: si registrano solo interventi già fatti (per quelli da fare c'è il piano di manutenzione)`)
  }
  if (at.getTime() < Date.UTC(2000, 0, 1)) throw new Error(`Data troppo vecchia: «${raw}»`)
  return at
}

/** Titoli confrontabili: maiuscole, accenti e spazi non contano. */
export const normTitle = (s: string | null | undefined): string =>
  (s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * Lo stesso intervento già registrato quel giorno su quella macchina:
 * con un piano conta il piano, senza piano conta il titolo (anche contro
 * gli interventi di un piano che si chiama così: è il doppione di chi ha
 * dimenticato plan_id).
 */
export function findDuplicateLog<T extends { plan_id?: string | null; title?: string | null }>(
  sameDay: T[],
  next: { plan_id?: string | null; title: string },
): T | undefined {
  if (next.plan_id) return sameDay.find(l => l.plan_id === next.plan_id)
  const t = normTitle(next.title)
  return sameDay.find(l => normTitle(l.title) === t)
}

export type LogMedia = { type: 'pdf' | 'photo'; url: string; name: string }

/** Come isPdfMedia di src/lib/logMedia.js: `type` da solo non basta, nel tempo ci sono finiti tre formati. */
export const isPdfMedia = (m: { type?: unknown; name?: unknown; url?: unknown } | null | undefined): boolean =>
  m?.type === 'pdf' || /\.pdf$/i.test(String(m?.name || '')) || /\.pdf$/i.test(String(m?.url || ''))

/**
 * I documenti della macchina da collegare a un intervento, nel formato di
 * `maintenance_logs.media` che scrive l'app (LogAttachmentsPicker):
 * [{ type: 'pdf' | 'photo', url, name }].
 *
 * Un documento della macchina non ha un id: lo identifica il suo URL (come
 * in update_/remove_machine_attachment, migration 073). Si accetta anche il
 * percorso nello storage (`machines/<id>/docs/…`, l'uploaded_path).
 */
export function logMediaFromDocuments(attachments: Record<string, any>[], ids: string[]): LogMedia[] {
  const out: LogMedia[] = []
  const seen = new Set<string>()
  for (const raw of ids) {
    const id = (raw || '').trim()
    if (!id) continue
    const path = id.replace(/^\/+/, '')
    const doc = attachments.find(a => typeof a?.url === 'string' &&
      (a.url === id || (path.startsWith('machines/') && a.url.endsWith(`/${path}`))))
    if (!doc) {
      throw new Error(`Documento non trovato tra quelli di questa macchina: ${id}. Caricalo prima con upload_document e passa l'url che restituisce.`)
    }
    if (seen.has(doc.url)) continue
    seen.add(doc.url)
    const pdf = isPdfMedia(doc)
    if (!pdf && doc.type !== 'image' && doc.type !== 'photo') {
      throw new Error(`«${doc.name || id}» è un ${doc.type || 'file'}: a un intervento si collegano solo PDF e foto`)
    }
    out.push({ type: pdf ? 'pdf' : 'photo', url: doc.url, name: doc.name || (pdf ? 'Documento.pdf' : 'Foto') })
  }
  return out
}

/** Gli allegati di un intervento registrato, per i risultati. */
export function logDocuments(media: unknown): { nome?: string; tipo: string; url: string }[] {
  if (!Array.isArray(media)) return []
  return media
    .filter(m => m && typeof m.url === 'string' && m.url)
    .map(m => ({
      ...(m.name ? { nome: String(m.name) } : {}),
      tipo: isPdfMedia(m) ? 'pdf' : m.type === 'video' ? 'video' : 'foto',
      url: m.url as string,
    }))
}

// ── Interventi corretti dopo (update_maintenance_log) ────────────────

/** 90 → «1h 30min», come formatMinutes di src/lib/maintenanceLog.js. */
export function formatMinutes(m: unknown): string | null {
  const n = Number(m)
  if (m == null || !Number.isFinite(n) || n <= 0) return null
  if (n < 60) return `${n} min`
  const h = Math.floor(n / 60)
  const rest = n % 60
  return rest ? `${h}h ${rest}min` : `${h}h`
}

const clipShort = (s: unknown, n = 60): string => {
  const t = String(s).replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}
const shown = (v: unknown): string => (v == null || v === '' ? '—' : `«${clipShort(v)}»`)

/** «foglio-ditta.pdf, 2 foto», come describeLogMedia dell'app. */
export function describeLogMedia(items: { type?: unknown; name?: unknown; url?: unknown }[]): string {
  const pdfs = items.filter(isPdfMedia).map(m => clipShort(m.name || 'documento', 40))
  const photos = items.length - pdfs.length
  return [...pdfs, photos > 0 && (photos === 1 ? '1 foto' : `${photos} foto`)].filter(Boolean).join(', ')
}

/**
 * Le righe di cronologia di una correzione (`extra_data.history`, 068),
 * con le parole di describeLogChanges di src/lib/maintenanceLog.js: chi
 * apre l'intervento nell'app legge il prima → dopo come se l'avesse
 * corretto da lì. `patch` ha solo i campi che cambiano davvero.
 */
export function describeLogUpdate(
  before: Record<string, any>,
  patch: Record<string, unknown>,
  added: { type?: unknown; name?: unknown; url?: unknown }[] = [],
): string[] {
  const out: string[] = []
  const labels: [string, string][] = [
    ['description', 'Cosa è stato fatto'],
    ['parts_replaced', 'Ricambi'],
    ['contractor_name', 'Ditta'],
    ['contractor_reference', 'Rif.'],
  ]
  for (const [key, label] of labels) {
    if (key in patch) out.push(`${label}: ${shown((before[key] || '').trim())} → ${shown(patch[key])}`)
  }
  if ('duration_minutes' in patch) {
    out.push(`Durata: ${formatMinutes(before.duration_minutes) || '—'} → ${formatMinutes(patch.duration_minutes) || '—'}`)
  }
  if (patch.is_external === true) out.push('Segnato come intervento di ditta esterna')
  if (added.length) out.push(`Allegati aggiunti: ${describeLogMedia(added)}`)
  return out
}
