/**
 * Dati di targa (migration 071) — `machines.nameplate` e
 * `machine_components.nameplate`:
 *
 *   { text, fields, photo_url, source: 'manuale' | 'ai',
 *     updated_at, updated_by, updated_by_name }
 *
 * Oggi si scrive solo `text`, a mano. `fields` e `photo_url` arriveranno
 * con la lettura della targhetta dalla foto: chi scrive il testo non li
 * deve cancellare.
 */

/** Il nuovo `nameplate` dopo una modifica del testo; quello di prima se il testo non è cambiato. */
export function buildNameplate(previous, text, user) {
  const clean = (text || '').trim()
  const prevText = (previous?.text || '').trim()
  if (clean === prevText) return previous || null
  const rest = { ...(previous || {}) }
  delete rest.text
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
