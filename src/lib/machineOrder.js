// Ordine dei macchinari negli elenchi (v5.50).
//
// Vale l'ordine dell'ufficio (`sort_order`), con una regola in più: le
// macchine di una stessa serie numerata (FV 1 … FV 35, BBT 18 … BBT 23,
// Gruppo Frigo 1-3) stanno una dopo l'altra, in ordine di numero, al posto
// della prima della serie. Così un fermentatore aggiunto dopo mesi (da
// console, dal campo o da Claude, che lo crea con ordine 0) finisce accanto
// ai suoi fratelli, senza rinumerare tutta l'area.
//
// La serie è il testo prima del primo numero, senza maiuscole né spazi:
// «FV 30 - 761hL» sta con «FV 12», «Compressore ZT22» con «Compressore ZT 37».

// Confronto dei nomi con i numeri letti come numeri: FV 2 prima di FV 10.
export const compareMachineNames = (a, b) =>
  (a || '').localeCompare(b || '', 'it', { numeric: true, sensitivity: 'base' })

function seriesOf(name) {
  const match = /^(\D+)(\d+)/.exec((name || '').trim())
  if (!match) return null
  const key = match[1].trim().toLowerCase()
  return key ? { key, num: Number(match[2]) } : null
}

export function sortMachines(list) {
  const items = (list || []).map(m => ({ m, s: seriesOf(m.name) }))

  // Posto della serie: il più basso tra gli ordini dei suoi membri. Lo 0
  // (macchina mai ordinata) conta solo se nessuno della serie ha un posto.
  const seriesPos = {}
  for (const { m, s } of items) {
    if (!s) continue
    const pos = m.sort_order || 0
    const cur = seriesPos[s.key]
    if (cur === undefined || (pos > 0 && (cur === 0 || pos < cur))) seriesPos[s.key] = pos
  }

  return items
    .map(x => ({
      ...x,
      pos: x.s ? seriesPos[x.s.key] : (x.m.sort_order || 0),
      group: x.s ? x.s.key : (x.m.name || '').trim().toLowerCase(),
    }))
    .sort((a, b) =>
      a.pos - b.pos
      || compareMachineNames(a.group, b.group)
      || (a.s?.num ?? 0) - (b.s?.num ?? 0)
      || compareMachineNames(a.m.name, b.m.name))
    .map(x => x.m)
}
