/**
 * Come si mostra una macchina quando non c'è la sua foto (v5.46).
 *
 * 1. `machineCover`: la foto della scheda; se manca, la prima foto della
 *    Galleria (la preferita, se c'è). Meglio una foto vera di un disegno.
 * 2. `machineKind`: se non c'è nessuna foto, il disegno tecnico del tipo
 *    di macchina (components/icons/MachineKindIcon), scelto dalle parole
 *    del nome (poi del modello e del costruttore). «FV 14» → serbatoio, «Tino Filtro» → tino di cottura,
 *    «Jungheinrich» → muletto. Se nessuna parola corrisponde: la macchina
 *    generica.
 *
 * Le regole sono in ordine: vince la prima che corrisponde. Per questo
 * «Piastra BBT» è uno scambiatore e non un serbatoio, «Flash
 * Pastorizzatore KEG» è uno scambiatore e non un fusto, «Tino Filtro» è un
 * tino e non un filtro.
 *
 * Per aggiungere un tipo: un disegno `<id>.webp` in src/assets/machineKinds
 * (linee bianche su trasparente, come gli altri) e una riga qui.
 */

const fold = (s) => String(s || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')

export const MACHINE_KINDS = [
  { id: 'fire',           label: 'Antincendio',       match: /incend|sprinkler|idrant|estint/ },
  { id: 'forklift',       label: 'Muletto',           match: /mulett|carrell|transpallet|jungheinrich|sollevat|elevator/ },
  { id: 'heat_exchanger', label: 'Scambiatore',       match: /piastr|scambiat|pastori?zz|recuperat/ },
  { id: 'chiller',        label: 'Gruppo frigo',      match: /chiller|frigo|glicol|refrigera|raffredd|evaporat/ },
  { id: 'steam',          label: 'Vapore',            match: /vapore|caldaia|boiler/ },
  { id: 'compressor',     label: 'Compressore',       match: /compressor|soffiant|aria compressa|essiccat/ },
  { id: 'kettle',         label: 'Sala cottura',      match: /\btin[oi]\b|cottura|bollitor|whirlpool|lauter|mash|ammost/ },
  { id: 'centrifuge',     label: 'Centrifuga',        match: /centrifug|separator|decanter|filtr/ },
  { id: 'keg',            label: 'Fusti',             match: /infust|\bkeg\b|fust[oi]/ },
  { id: 'bottling',       label: 'Imbottigliamento',  match: /imbottigl|riempit|tappat|tapp[oi]|etichett|sciacqu|isoblock|monoblocc|capsul|bottigl/ },
  { id: 'packaging',      label: 'Fine linea',        match: /carton|formatric|pallet|palett|avvolg|fardell|bilanc|ponderal|termoretr|confezion/ },
  { id: 'conveyor',       label: 'Nastri',            match: /nastr|trasportat|convogliat/ },
  { id: 'pump',           label: 'Pompa',             match: /pomp[ae]/ },
  { id: 'water',          label: 'Acqua',             match: /depura|acqu[ae]|osmos|addolc|piezometr|pozz[oi]|idric|fanghi/ },
  { id: 'chemical',       label: 'Chimica',           match: /chimic|dosagg|\bcip\b|deterg|sanific/ },
  { id: 'tank',           label: 'Serbatoio',         match: /serbato|\bfv\s*\d|\bfv\b|\bbbt\b|\bccv\b|\btl\b|tank|fermentat|maturat|silo|cisterna|\bco2\b|autoclav|cantina/ },
]

const findKind = (text) => {
  const t = fold(text)
  if (!t.trim()) return null
  return MACHINE_KINDS.find(k => k.match.test(t)) || null
}

/** Il tipo di macchina dal nome, poi da modello e costruttore; null = generica. */
export function machineKind(machine) {
  if (!machine) return null
  return findKind(machine.name) || findKind(`${machine.model || ''} ${machine.manufacturer || ''}`)
}

/** La foto da mostrare: quella della scheda, se no la prima della Galleria. */
export function machineCover(machine) {
  if (!machine) return null
  if (machine.photo_url) return machine.photo_url
  const photos = (machine.attachments || []).filter(a => a?.url && a.category === 'foto' && a.type === 'image')
  const pick = photos.find(a => a.is_favorite) || photos[0]
  return pick ? (pick.thumb_url || pick.url) : null
}
