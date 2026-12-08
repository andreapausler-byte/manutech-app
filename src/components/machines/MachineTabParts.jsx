/**
 * MachineTabParts — I pezzi ricorrenti dei tab della scheda macchina
 *
 * Intestazione di sezione e riga d'azione a piena larghezza: tornano in
 * tutti i tab con le stesse misure, e tenerle qui evita che si
 * allontanino una dall'altra. Per lo stato vuoto si usa `EmptyState` di
 * `components/ui`.
 *
 * Misure guanti: le righe d'azione sono da 68px, mai un link testuale.
 *
 * `CategorySheet` sta qui e non nel tab Doc da cui viene: la stessa
 * domanda ("cosa carichi?") la fa ora anche il tab Pezzi, e due copie
 * della lista cartelle sarebbero due liste che divergono.
 */

import { useState } from 'react'
import { X, Share2 } from 'lucide-react'
import { Camera3D, Gallery3D, CategoryIcon3D } from '../icons/Icon3D'
import { FIELD_DOC_CATEGORIES } from '../../lib/machineDocCategories'
import { buildDocumentText, shareOrCopy } from '../../lib/share'
import { useHaptic } from '../../hooks/useHaptic'
import { useToast } from '../../hooks/useToast'
import { padX } from './machineTabs'

export function TabHeading({ children }) {
  return (
    <p
      className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint"
      style={{ padding: '4vw 4vw 2.5vw' }}
    >
      {children}
    </p>
  )
}

// Lo stato vuoto condiviso (`components/ui`) non ha margini laterali —
// senza cornice il titolo tocca i bordi dello schermo.
export function TabEmptyFrame({ children }) {
  return <div style={{ ...padX, paddingTop: '10vw' }}>{children}</div>
}

/**
 * Azioni principali a griglia, due per riga: con quattro azioni in fila
 * da 68px il contenuto partiva a metà schermo. Bottoni da 84px, icona
 * grande, colore per azione: si riconoscono senza leggere.
 */
export function ActionGrid({ actions }) {
  return (
    <div className="grid grid-cols-2 gap-[2.5vw]" style={{ ...padX, paddingTop: '1vw', paddingBottom: '3vw' }}>
      {actions.map(a => (
        <button
          key={a.label}
          type="button"
          onClick={a.onClick}
          disabled={a.disabled}
          className="flex flex-col items-center justify-center gap-1.5 press-scale transition-colors disabled:opacity-50"
          style={{
            minHeight: 100, borderRadius: 16, padding: '10px 6px',
            background: `color-mix(in srgb, ${a.tone} 12%, transparent)`,
            border: `1px solid color-mix(in srgb, ${a.tone} 30%, transparent)`,
            color: a.tone,
          }}
        >
          {/* Icone 3D: a 44 px il disegno si legge prima dell'etichetta */}
          <a.icon size={44} />
          <span className="text-[15px] font-bold leading-tight text-center">{a.label}</span>
        </button>
      ))}
    </div>
  )
}

export function TabActionRow({ icon: Icon, label, onClick, tone }) {
  return (
    <button
      onClick={onClick}
      className="w-full h-[68px] flex items-center justify-center gap-2.5 border-t border-b active:bg-surface-3 transition-colors"
      style={{
        background: 'var(--color-surface-1)',
        borderColor: 'var(--color-border-subtle)',
        color: tone || 'var(--color-primary)',
      }}
    >
      {Icon && <Icon size={20} strokeWidth={2} />}
      <span className="font-mono text-[12px] uppercase tracking-wider">{label}</span>
    </button>
  )
}

// ──────────────────────────────────────────────────────────────
// ShareDocButton — il tasto a destra di una riga documento
// ──────────────────────────────────────────────────────────────
//
// Il documento si apre toccando il nome (la riga è il link); il tasto
// a destra lo passa a chi serve — il manuale al collega, lo schema al
// quadrista — col foglio di condivisione del telefono. Parte il link,
// non il file: un PDF da 20 MB non si scarica nel tempo di un tocco.
// Dove il foglio non c'è, il link finisce negli appunti.
export function ShareDocButton({ machine, doc }) {
  const haptic = useHaptic()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  const share = async () => {
    if (busy) return
    haptic.light()
    setBusy(true)
    const outcome = await shareOrCopy({ title: doc.name, text: buildDocumentText(machine, doc) })
    if (outcome === 'copied') toast.success('Link del documento copiato')
    if (outcome === 'failed') toast.error('Impossibile condividere')
    setBusy(false)
  }

  return (
    <button
      type="button"
      onClick={share}
      disabled={busy}
      aria-label={`Condividi ${doc.name}`}
      className="w-[56px] h-[56px] rounded-2xl flex items-center justify-center shrink-0 active:bg-surface-3 transition-colors"
      style={{ border: '1px solid var(--color-border)', opacity: busy ? 0.6 : 1 }}
    >
      <Share2 size={22} style={{ color: 'var(--color-primary)' }} />
    </button>
  )
}

// ──────────────────────────────────────────────────────────────
// CategorySheet — "cosa carichi?" prima di aprire il picker
// ──────────────────────────────────────────────────────────────
//
// Prima le foto: è il file che si carica più spesso, e senza la riga
// «Foto dal telefono» l'unico modo di aggiungerne una era scattarla di
// nuovo. Con `onCapture` (il tasto Carica in fondo alla scheda) c'è anche
// «Scatta foto», così da lì si arriva a tutto. Sotto, le cartelle
// documenti.
const PHOTO_OPTION = { id: 'foto', label: 'Foto dal telefono', desc: 'Dalla galleria, anche più di una' }

function PhotoRow({ icon: Icon, label, desc, onClick }) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-[3vw] border-t text-left active:bg-surface-2 transition-colors"
      style={{ ...padX, minHeight: 76, borderColor: 'var(--color-border-subtle)' }}
    >
      <span className="w-[52px] h-[52px] flex items-center justify-center shrink-0" aria-hidden="true">
        <Icon size={48} />
      </span>
      <span className="flex-1 min-w-0" style={{ paddingTop: '2.5vw', paddingBottom: '2.5vw' }}>
        <span className="block text-[18px] font-bold text-themed">{label}</span>
        <span className="block text-[13px] text-muted" style={{ marginTop: 2 }}>{desc}</span>
      </span>
    </button>
  )
}

export function CategorySheet({ onPick, onCapture, onClose }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-category-title"
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" aria-hidden="true" />
      <div
        className="relative w-full max-w-lg bg-surface-1 border-t border-token rounded-t-3xl animate-slide-up safe-area-bottom"
        style={{ maxHeight: '80vh', overflowY: 'auto', paddingBottom: '6vw' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-[3vw]" style={{ ...padX, paddingTop: '4vw', paddingBottom: '3vw' }}>
          <h3 id="doc-category-title" className="flex-1 text-xl font-bold text-themed">Cosa carichi?</h3>
          <button
            onClick={onClose}
            aria-label="Annulla"
            className="w-[56px] h-[56px] rounded-2xl bg-surface-2 flex items-center justify-center shrink-0 active:bg-surface-3"
          >
            <X size={22} className="text-muted" />
          </button>
        </div>

        {onCapture && (
          <PhotoRow icon={Camera3D} label="Scatta foto" desc="Apre la fotocamera" onClick={onCapture} />
        )}
        <PhotoRow icon={Gallery3D} label={PHOTO_OPTION.label} desc={PHOTO_OPTION.desc}
          onClick={() => onPick(PHOTO_OPTION.id)} />

        <p
          className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint border-t"
          style={{ ...padX, paddingTop: '4vw', paddingBottom: '2vw', borderColor: 'var(--color-border-subtle)' }}
        >
          Documenti · PDF o foto
        </p>

        {FIELD_DOC_CATEGORIES.map(cat => (
          <button
            key={cat.id}
            onClick={() => onPick(cat.id)}
            className="w-full flex items-center gap-[3vw] border-t text-left active:bg-surface-2 transition-colors"
            style={{ ...padX, minHeight: 72, borderColor: 'var(--color-border-subtle)' }}
          >
            <span className="w-[52px] h-[52px] flex items-center justify-center shrink-0" aria-hidden="true">
              <CategoryIcon3D category={cat.id} size={44} />
            </span>
            <span className="flex-1 min-w-0" style={{ paddingTop: '2.5vw', paddingBottom: '2.5vw' }}>
              <span className="block text-[18px] font-medium text-themed">{cat.label}</span>
              <span className="block font-mono text-[11px] text-faint truncate" style={{ marginTop: 4 }}>
                {cat.desc}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
