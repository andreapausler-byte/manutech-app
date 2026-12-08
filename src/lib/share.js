// Condivisione verso WhatsApp/clipboard di segnalazioni, chat e, dalla
// v5.41, della scheda macchina: targhetta, documenti, foto.
// I testi sono composti in italiano con i label di constants.js.
// Tre canali di uscita, scelti dal chiamante:
//   - openWhatsApp(text)  → wa.me (o scheme whatsapp:// da PWA installata
//     su iOS, dove wa.me apre una pagina intermedia invece dell'app)
//   - nativeShare({...})  → navigator.share (share sheet di sistema)
//   - copyText(text)      → clipboard

import { STATUS, SEVERITY, REPORT_TYPES, formatDate, formatTicketId } from './constants'
import { splitPlateText } from './nameplate'

const ROLE_LABELS = { admin: 'Admin', tecnico: 'Tecnico', operatore: 'Operatore', guest: 'Ospite' }

// Oltre questa soglia di caratteri encoded il link wa.me rischia il
// troncamento (limite pratico URL/intent Android ~2000 caratteri):
// si ripiega sulla copia in clipboard.
const WA_TEXT_LIMIT = 1800
const DESCRIPTION_LIMIT = 600
const PHOTO_LINKS_LIMIT = 3

// In demo mode i media sono data-URL base64: non condivisibili fuori dall'app.
export const isShareableUrl = (url) => typeof url === 'string' && /^https?:\/\//i.test(url)

export const reportAppLink = (report) => `${window.location.origin}/reports/${report.id}`
export const guestChatLink = (reportId, token) => `${window.location.origin}/guest/${reportId}/${token}`

// ── Composizione testi ───────────────────────────────────

// Riepilogo testuale della segnalazione, pronto da incollare in una chat.
// `url` è il link di coda; con `guest: true` la call-to-action spiega che
// non serve login (link ospite), altrimenti punta all'app.
export function buildReportSummary(report, { url, guest = false } = {}) {
  const lines = []
  const tk = formatTicketId(report)
  lines.push(`🔧 ${tk ? `${tk} — ` : ''}${report.title}`)

  const meta = []
  if (report.machine) meta.push(`Macchina: ${report.machine}`)
  const sev = SEVERITY[report.severity]
  if (sev) meta.push(`Gravità: ${sev.label}`)
  const st = STATUS[report.status]
  if (st) meta.push(`Stato: ${st.label}`)
  if (meta.length) lines.push(meta.join(' · '))

  const type = REPORT_TYPES[report.type]
  if (type) lines.push(`Tipo: ${type.label}`)

  const assignee = report.assigned_to_user?.name || report.assigned_to_name
  if (assignee) lines.push(`Assegnata a: ${assignee}`)

  const author = report.created_by_user?.name || report.created_by_name
  const created = formatDate(report.created_at)
  if (author || created) {
    lines.push(`Segnalata${author ? ` da ${author}` : ''}${created ? ` · ${created}` : ''}`)
  }

  const description = (report.description || '').trim()
  if (description) {
    lines.push('')
    lines.push(description.length > DESCRIPTION_LIMIT
      ? `${description.slice(0, DESCRIPTION_LIMIT).trimEnd()}…`
      : description)
  }

  const photoUrls = (report.media || [])
    .filter(m => m?.type === 'photo' && isShareableUrl(m.url))
    .map(m => m.url)
  if (photoUrls.length) {
    lines.push('')
    photoUrls.slice(0, PHOTO_LINKS_LIMIT).forEach(u => lines.push(`📷 ${u}`))
    if (photoUrls.length > PHOTO_LINKS_LIMIT) {
      lines.push(`(+${photoUrls.length - PHOTO_LINKS_LIMIT} altre foto)`)
    }
  }

  if (url) {
    lines.push('')
    lines.push(guest ? '👉 Segui e rispondi (senza login):' : '👉 Apri in ManuTech:')
    lines.push(url)
  }

  return lines.join('\n')
}

// Trascrizione testuale della chat di una segnalazione. I commenti vocali
// entrano col testo trascritto (già in comments.text); i media compaiono
// come link solo se puntano a URL pubblici.
export function buildChatTranscript(report, comments, { url, guest = false } = {}) {
  const tk = formatTicketId(report)
  const lines = [`💬 Chat ${tk ? `${tk} — ` : ''}${report.title}`, '']

  const MEDIA_ICONS = { photo: '📷', video: '🎬', audio: '🎙️' }
  for (const c of comments || []) {
    if (c.deleted_at) continue
    const who = c.user_name || 'Utente'
    const role = ROLE_LABELS[c.user_role] || c.user_role
    const text = (c.text || '').trim()
    lines.push(`[${formatDate(c.created_at)}] ${who}${role ? ` (${role})` : ''}: ${text}`)
    for (const m of c.media || []) {
      if (!isShareableUrl(m?.url)) continue
      lines.push(`${MEDIA_ICONS[m.type] || '📎'} ${m.url}`)
    }
  }

  if (url) {
    lines.push('')
    lines.push(guest ? '👉 Continua la conversazione (senza login):' : '👉 Apri in ManuTech:')
    lines.push(url)
  }

  return lines.join('\n')
}

// La targhetta come testo da incollare: in una chat col fornitore, in
// un ordine ricambi, in una mail. Una voce per riga, perché chi la riceve
// cerca la matricola o la tensione, non legge il paragrafo.
// Con `photoLink` in coda il link alla foto (quando la foto non viaggia
// già come allegato).
export function buildNameplateText(machine, { photoLink = true } = {}) {
  const lines = [`🏷️ Targhetta — ${machine.name}`]
  if (machine.manufacturer) lines.push(`Costruttore: ${machine.manufacturer}`)
  if (machine.model) lines.push(`Modello: ${machine.model}`)
  if (machine.serial_number) lines.push(`Matricola: ${machine.serial_number}`)
  if (machine.year) lines.push(`Anno: ${machine.year}`)
  const items = splitPlateText(machine.nameplate?.text)
  if (items.length) {
    lines.push('Dati di targa:')
    items.forEach(i => lines.push(`• ${i}`))
  }
  const photo = machine.nameplate?.photo_url
  if (photoLink && isShareableUrl(photo)) lines.push(`📷 ${photo}`)
  return lines.join('\n')
}

// Un documento della macchina: nome, di che macchina (e pezzo) è, link.
export function buildDocumentText(machine, doc) {
  const where = [machine?.name, doc.component_name].filter(Boolean).join(' · ')
  return [`📄 ${doc.name}`, where, doc.url].filter(Boolean).join('\n')
}

// ── Canali di uscita ─────────────────────────────────────

export const canNativeShare = () => typeof navigator !== 'undefined' && !!navigator.share

// Esiti: 'shared' | 'aborted' (annullato dall'utente) | 'failed' | 'unsupported'
// Con `files` (già pronti: vedi `fetchShareFile`) la foto viaggia come
// allegato, dove il telefono lo permette; altrimenti parte solo il testo.
export async function nativeShare({ title, text, files = null }) {
  if (!canNativeShare()) return 'unsupported'
  const data = { title, text }
  if (files?.length && navigator.canShare?.({ files })) data.files = files
  try {
    await navigator.share(data)
    return 'shared'
  } catch (err) {
    return err?.name === 'AbortError' ? 'aborted' : 'failed'
  }
}

// Fuori da https o con i permessi negati `navigator.clipboard` non c'è o
// rifiuta: il vecchio execCommand su un textarea nascosto copre quei casi.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
  } catch (err) {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    if (!ok) throw err
  }
}

// Condividi col foglio di sistema; dove non c'è, o non va, copia il testo.
// Esiti: 'shared' | 'aborted' | 'copied' | 'failed'
export async function shareOrCopy({ title, text, files = null }) {
  const outcome = await nativeShare({ title, text, files })
  if (outcome === 'shared' || outcome === 'aborted') return outcome
  try {
    await copyText(text)
    return 'copied'
  } catch {
    return 'failed'
  }
}

// La foto come file da allegare alla condivisione. Va preparata PRIMA del
// tocco: `navigator.share` vuole il gesto dell'utente, e un download in
// mezzo lo fa scadere (vedi ShareReportSheet). Chi la usa la scarica
// quando la foto compare (è la stessa che il browser ha appena mostrato)
// e al tocco usa quello che c'è; se non c'è ancora, parte il link.
// `null` se il telefono non sa condividere file o il download non va.
export async function fetchShareFile(url, name) {
  if (typeof File === 'undefined' || !navigator.canShare) return null
  if (typeof url !== 'string' || !/^(https?:|data:)/i.test(url)) return null
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    const type = blob.type || 'image/jpeg'
    const ext = type.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg'
    const safe = (name || 'foto').replace(/[\\/:*?"<>|]+/g, ' ').trim()
    const file = new File([blob], /\.[a-z0-9]{2,4}$/i.test(safe) ? safe : `${safe}.${ext}`, { type })
    return navigator.canShare({ files: [file] }) ? file : null
  } catch {
    return null
  }
}

const isIosStandalonePwa = () => {
  const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches
    || window.navigator.standalone === true
  // iPadOS si presenta come 'Macintosh': il touch lo distingue da un Mac
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  return standalone && ios
}

// Esiti: 'opened' | 'copied' (testo oltre soglia wa.me, o popup bloccato
// dal browser → clipboard)
export async function openWhatsApp(text) {
  const encoded = encodeURIComponent(text)
  if (encoded.length > WA_TEXT_LIMIT) {
    await copyText(text)
    return 'copied'
  }
  if (isIosStandalonePwa()) {
    window.location.href = `whatsapp://send?text=${encoded}`
    return 'opened'
  }
  const win = window.open(`https://wa.me/?text=${encoded}`, '_blank', 'noopener,noreferrer')
  if (!win) {
    await copyText(text)
    return 'copied'
  }
  return 'opened'
}
