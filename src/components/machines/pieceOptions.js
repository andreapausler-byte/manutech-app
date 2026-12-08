/**
 * La scelta «Su»: tutta la macchina o uno dei suoi pezzi.
 *
 * Serve a due fogli — nuovo piano e registra intervento — che la fanno
 * nello stesso modo: chip «Tutta la macchina», poi i pezzi nell'ordine
 * della scheda, ognuno seguito da quelli che ha dentro (col nome del
 * pezzo che li contiene sotto, così due «Valvola» non si confondono).
 */

export const WHOLE_MACHINE = '__machine__'

export function pieceOptions(components = []) {
  const out = [{ id: WHOLE_MACHINE, label: 'Tutta la macchina' }]
  for (const g of components.filter(c => !c.parent_id)) {
    out.push({ id: g.id, label: g.name })
    for (const p of components.filter(c => c.parent_id === g.id)) {
      out.push({ id: p.id, label: p.name, sub: g.name })
    }
  }
  return out
}
