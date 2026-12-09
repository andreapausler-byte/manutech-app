/**
 * Cosa manca alla scheda di una macchina.
 *
 * Cinque voci, quelle che servono davanti alla macchina e che in
 * anagrafica mancano più spesso (dicembre 2026: 35 macchine su 60 senza
 * nessun file, nessuno schema elettrico). Le mostrano la card
 * dell'elenco e la scheda in console: una voce spenta è un lavoro da
 * fare, e un clic porta dove si fa.
 *
 * `short` è il nome breve per la riga «Mancano: …» della card,
 * `folder` la cartella documenti dove si carica quello che manca
 * (null = si completa da «Modifica»). Le icone le sceglie la console
 * (pages/admin/machines/CompletenessRow).
 */

const hasFile = (attachments, categories) =>
  (attachments || []).some(a => categories.includes(a.category))

export const COMPLETENESS_ITEMS = [
  {
    id: 'foto', label: 'Foto', short: 'Foto', folder: 'foto',
    check: m => !!m.photo_url || (m.attachments || []).some(a => a.category === 'foto' || (!a.category && a.type === 'image')),
  },
  {
    id: 'targa', label: 'Dati di targa', short: 'Targa', folder: null,
    check: m => !!(m.nameplate?.text || m.nameplate?.photo_url || (m.serial_number || '').trim()),
  },
  {
    id: 'manuale', label: 'Manuale', short: 'Manuale', folder: 'manuale_uso',
    check: m => hasFile(m.attachments, ['manuale_uso', 'manuale_manutenzione']),
  },
  {
    id: 'schema', label: 'Schema elettrico', short: 'Schema', folder: 'schema_elettrico',
    check: m => hasFile(m.attachments, ['schema_elettrico']),
  },
  {
    id: 'ce', label: 'Certificato CE', short: 'CE', folder: 'certificato',
    check: m => hasFile(m.attachments, ['certificato']),
  },
]

/** { items: [{ ...voce, ok }], done, total, missing: [label] } */
export function machineCompleteness(machine) {
  const items = COMPLETENESS_ITEMS.map(({ check, ...item }) => ({ ...item, ok: !!machine && check(machine) }))
  const done = items.filter(i => i.ok).length
  return {
    items,
    done,
    total: items.length,
    missing: items.filter(i => !i.ok).map(i => i.label),
  }
}
