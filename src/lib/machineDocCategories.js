/**
 * Le cartelle documentali di un macchinario.
 *
 * `id` è il valore che finisce in `attachment.category`, ed è la stessa
 * whitelist che la RPC `add_machine_attachment` (migration 071) applica
 * lato server: aggiungere una voce qui senza aggiungerla anche là
 * produce upload rifiutati con "Categoria non ammessa".
 *
 * Icone e colori restano nella scheda admin, che è l'unica a mostrarle
 * come cartelle: qui vive solo quello che serve da entrambe le parti.
 */

export const MACHINE_DOC_CATEGORIES = [
  { id: 'foto', label: 'Galleria Foto', desc: 'Foto, targhette, dettagli installazione', uploadType: 'image' },
  { id: 'scheda_tecnica', label: 'Schede Tecniche', desc: 'Datasheet, P&ID, dati di targa', uploadType: 'pdf' },
  // v5.38 — Il documento più cercato davanti al quadro: cartella sua.
  { id: 'schema_elettrico', label: 'Schemi Elettrici', desc: 'Quadri, morsettiere, PLC', uploadType: 'pdf' },
  { id: 'manuale_uso', label: "Istruzioni d'Uso", desc: 'Avvio, arresto, funzionamento', uploadType: 'pdf' },
  { id: 'manuale_manutenzione', label: 'Manutenzione', desc: 'Procedure preventive e CIP', uploadType: 'pdf' },
  { id: 'intervento_esterno', label: 'Ditta Esterna', desc: 'Rapporti tecnici esterni e fornitori', uploadType: 'pdf' },
  { id: 'contratto_manutenzione', label: 'Contratti Manut.', desc: 'Contratti attivi e scadenze SLA', uploadType: 'pdf' },
  { id: 'certificato', label: 'Certificati', desc: 'Dichiarazioni CE, ispezioni, tarature', uploadType: 'pdf' },
]

export const MACHINE_DOC_CATEGORY_BY_ID = Object.fromEntries(
  MACHINE_DOC_CATEGORIES.map(c => [c.id, c])
)

// Le cartelle documenti del foglio «Cosa carichi?» sul telefono: tutte
// tranne le foto, che il foglio offre a parte come prima voce (galleria
// del telefono, più foto insieme) e che hanno anche Scatta e Carica
// nella galleria della scheda.
export const FIELD_DOC_CATEGORIES = MACHINE_DOC_CATEGORIES.filter(c => c.id !== 'foto')

export const categoryLabel = (id) => MACHINE_DOC_CATEGORY_BY_ID[id]?.label || id
