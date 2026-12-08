/**
 * Il QR della macchina è un link (v5.38): `https://<app>/machines/<id>`.
 *
 * Inquadrato con la fotocamera del telefono apre la scheda, senza dover
 * prima aprire l'app e cercare lo scanner. Prima era un JSON
 * `{"id": "...", "name": "..."}` che leggeva solo lo scanner interno: le
 * etichette già stampate restano valide, `parseMachineQR` capisce
 * entrambi i formati.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Il dominio stampato sull'etichetta: quello di produzione se è
// configurato, altrimenti quello da cui si genera il QR. Un QR generato da
// un'anteprima porterebbe all'anteprima, che prima o poi sparisce.
export function machineUrl(id, origin = import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin) {
  return `${origin.replace(/\/+$/, '')}/machines/${id}`
}

/** L'id nel percorso `/machines/<id>`, o null. */
export function machineIdFromPath(pathname = window.location.pathname) {
  const match = pathname.match(/^\/machines\/([^/?#]+)\/?$/)
  return match ? decodeURIComponent(match[1]) : null
}

/**
 * Cosa c'è in un QR: `{ id, name }` (name può mancare) o null.
 * Accetta il link nuovo (di qualsiasi dominio: anteprime e produzione),
 * il JSON vecchio e un id nudo.
 */
export function parseMachineQR(text) {
  const raw = (text || '').trim()
  if (!raw) return null
  try {
    const url = new URL(raw)
    const id = machineIdFromPath(url.pathname)
    if (id) return { id, name: null }
  } catch { /* non è un link */ }
  try {
    const parsed = JSON.parse(raw)
    if (parsed && (parsed.id || parsed.name)) return { id: parsed.id || null, name: parsed.name || null }
  } catch { /* non è JSON */ }
  if (UUID.test(raw)) return { id: raw, name: null }
  return null
}
