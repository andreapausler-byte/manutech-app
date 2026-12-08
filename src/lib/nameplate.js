/**
 * Dati di targa (migration 071) — `machines.nameplate` e
 * `machine_components.nameplate`:
 *
 *   { text, fields, photo_url, source: 'manuale' | 'ai',
 *     updated_at, updated_by, updated_by_name }
 *
 * Dal telefono si scatta la foto (`photo_url`) e, se si vuole, si scrive
 * il testo. `fields` arriverà con la lettura della targhetta dalla foto:
 * chi scrive il testo non lo deve cancellare.
 */

/**
 * I dati di targa trascritti, a voci: «Codice K 2505737 · 18 kW · 400 V …»
 * → ['Codice K 2505737', '18 kW', '400 V …']. Separano «·», «•», «;» e
 * l'a capo; la virgola no («400 V, 50 Hz» è una voce sola).
 */
export const splitPlateText = (text) => (text || '')
  .split(/\s*(?:·|•|;|\n)\s*/)
  .map(s => s.trim())
  .filter(Boolean)

/**
 * Il nuovo `nameplate` dopo una modifica del testo o una foto nuova;
 * quello di prima se non è cambiato niente.
 */
export function buildNameplate(previous, text, user, photoUrl = null) {
  const clean = (text || '').trim()
  const prevText = (previous?.text || '').trim()
  const newPhoto = !!photoUrl && photoUrl !== previous?.photo_url
  if (clean === prevText && !newPhoto) return previous || null
  const rest = { ...(previous || {}) }
  delete rest.text
  if (newPhoto) rest.photo_url = photoUrl
  const hasOther = rest.fields && Object.keys(rest.fields).length > 0
  if (!clean && !hasOther && !rest.photo_url) return null
  return {
    ...rest,
    ...(clean ? { text: clean } : {}),
    source: rest.source === 'ai' ? 'ai' : 'manuale',
    updated_at: new Date().toISOString(),
    updated_by: user?.id || null,
    updated_by_name: user?.name || null,
  }
}

export const toYear = (v) => {
  const n = parseInt(v, 10)
  return Number.isFinite(n) && n >= 1900 && n <= 2100 ? n : null
}
