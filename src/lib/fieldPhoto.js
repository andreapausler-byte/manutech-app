/**
 * Le foto dei moduli del campo — la macchina intera e la sua targhetta.
 *
 * Davanti alla macchina, con i guanti, una foto si fa; costruttore,
 * modello e matricola scritti a mano no. La foto della targhetta è il
 * dato vero: chi completa la scheda dopo (l'ufficio, o la lettura
 * automatica) parte da lì.
 *
 * Ogni foto entra nella galleria della macchina come le altre (categoria
 * `foto`, sotto il pezzo se è di un pezzo): un file solo, un posto solo.
 */

import { db } from './supabase'

/**
 * Chiede una foto; `onFile` riceve il file scelto.
 *
 * Niente `capture`: il telefono offre fotocamera e galleria insieme. La
 * targhetta spesso è già nel rullino (fotografata prima, o arrivata in
 * chat), e con la sola fotocamera l'unica strada era caricarla in
 * galleria, dove non diventa la foto della targhetta.
 */
export function pickImage(onFile) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.onchange = (e) => {
    const file = e.target.files?.[0]
    if (file) onFile(file)
  }
  input.click()
}

/** Comprime, carica e aggiunge alla galleria. Ritorna l'URL. */
export async function uploadFieldPhoto({
  machineId, file, compress, name, prefix = 'foto',
  componentId = null, componentName = null, uploadedByName = null,
}) {
  const { file: small } = await compress(file)
  const url = await db.uploadFile('attachments', `${machineId}/${prefix}-${Date.now()}`, small)
  await db.addMachineAttachment(machineId, {
    url, type: 'image', category: 'foto', name,
    component_id: componentId, component_name: componentName,
    uploaded_by_name: uploadedByName,
  })
  return url
}
