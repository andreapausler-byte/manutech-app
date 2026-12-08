/**
 * Le quattro schede della scheda macchina (v5.38; erano sei).
 *
 *   Documenti     — schemi, manuali, scheda tecnica e foto: quello che
 *                   si cerca arrivando davanti alla macchina col QR. È la
 *                   scheda d'apertura.
 *   Pezzi         — "di quale pezzo si tratta", e da lì foto, file,
 *                   intervento e guasto su quel pezzo.
 *   Segnalazioni  — cosa non va adesso, e sotto lo storico di cosa è
 *                   stato fatto.
 *   Manutenzione  — i piani, scaduti in cima.
 *
 * Foto e Storico non sono più schede proprie: con sei colonne le
 * etichette erano "Segnal." e "Manut." a 9px, illeggibili con i guanti.
 * Con quattro si scrivono per intero.
 */

import { DocsIcon, PartsIcon, FaultIcon, MaintenanceIcon } from '../icons/Pictograms'

export const MACHINE_TABS = [
  { id: 'documenti', label: 'Documenti', icon: DocsIcon },
  { id: 'componenti', label: 'Pezzi', icon: PartsIcon },
  { id: 'segnalazioni', label: 'Segnalazioni', icon: FaultIcon },
  { id: 'manutenzioni', label: 'Manutenzione', icon: MaintenanceIcon },
]

export const DEFAULT_MACHINE_TAB = 'documenti'

/**
 * Spaziature inline della scheda macchina.
 *
 * `src/styles/index.css` apre con un reset `* { margin: 0; padding: 0 }`
 * fuori da `@layer`: in Tailwind v4 il CSS senza layer batte le utility,
 * quindi `px-[4vw]`, `p-4` e `space-y-*` non producono nulla in tutta
 * l'app. Finché il reset resta com'è, qui le spaziature vanno inline —
 * lo style attributo il reset non lo tocca.
 */
export const GUTTER = '4vw'

export const padX = { paddingLeft: GUTTER, paddingRight: GUTTER }

export const padRow = { paddingTop: '3.5vw', paddingBottom: '3.5vw' }
