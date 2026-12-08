/**
 * MCP ManuTech — funzioni pure (niente rete, niente DB): si provano con
 * `deno test` senza Supabase.
 */

export const DAY_MS = 24 * 60 * 60 * 1000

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
 * (rosso se scaduto o scade oggi, ambra nell'ultima settimana).
 */
export function planDue(
  plan: { frequency_days: number; created_at: string },
  lastDoneAt: string | null,
  now = new Date(),
) {
  const base = lastDoneAt || plan.created_at
  const daysSince = Math.floor((now.getTime() - new Date(base).getTime()) / DAY_MS)
  const daysLeft = plan.frequency_days - daysSince
  const due = new Date(new Date(base).getTime() + plan.frequency_days * DAY_MS)
  const status = daysLeft <= 0 ? 'scaduta' : daysLeft <= 7 ? 'in_scadenza' : 'in_regola'
  const label = daysLeft < 0 ? `Scaduta da ${-daysLeft} g`
    : daysLeft === 0 ? 'Scade oggi'
    : `Scade tra ${daysLeft} g`
  return { due_date: due.toISOString().slice(0, 10), days_left: daysLeft, status, label }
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
