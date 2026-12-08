/**
 * FieldFormParts — I moduli che si compilano davanti alla macchina
 *
 * Nuova macchina, modifica scheda, nuovo pezzo, nuovo piano: quattro
 * moduli con le stesse misure, quindi un posto solo.
 *
 * Lo schema dei moduli è sempre lo stesso: in vista solo quello che si
 * fa con i guanti (un nome, una scelta a chip, una foto); il resto in
 * «Altri dati», chiuso, per chi ha tempo o lo completa dall'ufficio.
 *
 * Misure guanti: campi da 60px con testo da 18px (sotto i 16px iOS
 * ingrandisce la pagina), chip da 56px che si scelgono senza mirare,
 * tasto salva da 68px a piena larghezza. Spaziature inline: il reset
 * globale annulla p-*, m-* e space-y-*.
 */

import { X, Camera, ChevronDown } from 'lucide-react'
import { useHaptic } from '../../hooks/useHaptic'

const labelStyle = {
  display: 'block', fontSize: 15, fontWeight: 700,
  color: 'var(--color-text)', marginBottom: 8,
}

export function Field({ label, hint, children }) {
  return (
    <div>
      {label && <label style={labelStyle}>{label}</label>}
      {children}
      {hint && (
        <p className="text-[13px] text-faint leading-relaxed" style={{ marginTop: 6 }}>{hint}</p>
      )}
    </div>
  )
}

const inputStyle = {
  width: '100%', minHeight: 60, borderRadius: 16,
  padding: '0 16px', fontSize: 18,
}

export function BigInput({ style, ...props }) {
  return <input className="input-field" style={{ ...inputStyle, ...style }} {...props} />
}

export function BigTextarea({ style, rows = 3, ...props }) {
  return (
    <textarea
      className="input-field"
      rows={rows}
      style={{ ...inputStyle, padding: '14px 16px', resize: 'none', lineHeight: 1.45, ...style }}
      {...props}
    />
  )
}

/**
 * Chip a scelta singola. `options` = [{ id, label, color?, sub? }].
 * Con `allowNone` un secondo tocco sulla chip scelta la toglie.
 */
export function Chips({ options, value, onChange, allowNone = false }) {
  const haptic = useHaptic()
  return (
    <div className="flex flex-wrap gap-2.5">
      {options.map(o => {
        const selected = value === o.id
        const color = o.color || 'var(--color-primary)'
        return (
          <button
            key={o.id ?? 'none'}
            type="button"
            aria-pressed={selected}
            onClick={() => {
              haptic.light()
              onChange(selected && allowNone ? null : o.id)
            }}
            className="flex items-center gap-2 press-scale transition-colors"
            style={{
              minHeight: 56, padding: '0 18px', borderRadius: 16,
              fontSize: 16, fontWeight: 700, textAlign: 'left',
              background: selected ? `color-mix(in srgb, ${color} 16%, transparent)` : 'var(--color-surface-2)',
              border: `2px solid ${selected ? color : 'transparent'}`,
              color: selected ? 'var(--color-text)' : 'var(--color-text-secondary)',
            }}
          >
            {o.color && (
              <span className="shrink-0" style={{ width: 12, height: 12, borderRadius: 4, background: o.color }} />
            )}
            <span>
              {o.label}
              {o.sub && (
                <span className="block font-mono text-[10.5px] uppercase tracking-wider text-faint" style={{ marginTop: 2 }}>
                  {o.sub}
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Tasto salva da 68px: verde pieno, spinner mentre salva. */
export function SaveButton({ onClick, disabled, saving, icon: Icon, children, color = '#22c55e' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || saving}
      className="w-full flex items-center justify-center gap-2.5 press-scale transition-all"
      style={{
        height: 68, borderRadius: 18, fontSize: 18, fontWeight: 800, color: '#fff',
        background: disabled ? 'var(--color-surface-3)' : color,
        boxShadow: disabled ? 'none' : `0 6px 22px color-mix(in srgb, ${color} 35%, transparent)`,
        opacity: saving ? 0.7 : 1,
      }}
    >
      {saving
        ? <span className="w-6 h-6 border-2 border-white/30 border-t-white rounded-full animate-spin" />
        : <>{Icon && <Icon size={22} />} {children}</>}
    </button>
  )
}

/**
 * Foglio dal basso con intestazione e tasto in fondo sempre visibile:
 * con la tastiera aperta il tasto non deve finire sotto la piega.
 */
export function FormSheet({ title, subtitle, icon: Icon, tone = '#22d3ee', onClose, children, footer, labelId }) {
  return (
    // kb-fit / kb-sheet: con la tastiera aperta il pannello sta sopra i
    // tasti, col pulsante Salva visibile (lib/keyboardViewport).
    <div className="kb-fit fixed inset-0 z-50 flex items-end justify-center" onClick={onClose}
      role="dialog" aria-modal="true" aria-labelledby={labelId}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" aria-hidden="true" />
      <div
        className="kb-sheet relative w-full max-w-lg bg-surface-1 border-t border-token rounded-t-3xl animate-slide-up flex flex-col"
        style={{ maxHeight: '92dvh' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 shrink-0" style={{ padding: '4vw 4vw 3vw' }}>
          {Icon && (
            <span className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: `color-mix(in srgb, ${tone} 16%, transparent)` }}>
              <Icon size={24} style={{ color: tone }} />
            </span>
          )}
          <div className="flex-1 min-w-0">
            <h3 id={labelId} className="text-lg font-bold text-themed leading-tight">{title}</h3>
            {subtitle && <p className="text-sm text-faint truncate" style={{ marginTop: 2 }}>{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Chiudi"
            className="w-[56px] h-[56px] rounded-2xl bg-surface-2 flex items-center justify-center shrink-0 active:bg-surface-3">
            <X size={22} className="text-muted" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain" style={{ padding: '1vw 5vw 5vw' }}>
          <div className="flex flex-col gap-5">{children}</div>
        </div>
        {footer && (
          <div className="shrink-0 border-t border-token"
            style={{ padding: '3vw 5vw', paddingBottom: 'max(4vw, env(safe-area-inset-bottom))' }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Riquadro foto: vuoto è un tasto da 112px che fa scegliere tra
 * fotocamera e galleria del telefono; pieno mostra la foto, che si cambia
 * toccandola, e la X per toglierla (se c'è `onClear`). Due affiancati
 * (macchina e targhetta) stanno in una riga.
 */
export function PhotoTile({ label, preview, onPick, onClear }) {
  const haptic = useHaptic()
  if (preview) {
    return (
      <div className="relative rounded-2xl overflow-hidden" style={{ aspectRatio: '4 / 3', background: 'var(--color-surface-2)' }}>
        {/* Toccare la foto la rifà: con i guanti è più facile che centrare la X */}
        {onPick
          ? (
            <button type="button" onClick={() => { haptic.light(); onPick() }} aria-label={`Cambia: ${label}`}
              className="w-full h-full">
              <img src={preview} alt={label} className="w-full h-full object-cover" />
            </button>
          )
          : <img src={preview} alt={label} className="w-full h-full object-cover" />}
        <span className="absolute font-mono text-[11px] uppercase tracking-wider rounded-lg"
          style={{ left: 8, bottom: 8, padding: '4px 8px', background: 'rgba(0,0,0,0.6)', color: '#fff' }}>
          {label}
        </span>
        {onClear && (
          <button type="button" onClick={() => { haptic.light(); onClear() }} aria-label={`Togli: ${label}`}
            className="absolute w-[56px] h-[56px] rounded-2xl flex items-center justify-center"
            style={{ top: 6, right: 6, background: 'rgba(0,0,0,0.6)' }}>
            <X size={24} style={{ color: '#fff' }} />
          </button>
        )}
      </div>
    )
  }
  return (
    <button type="button" onClick={() => { haptic.light(); onPick() }}
      className="w-full flex flex-col items-center justify-center gap-2 press-scale"
      style={{
        minHeight: 112, borderRadius: 16, fontSize: 16, fontWeight: 700,
        background: 'rgba(34,197,94,0.08)', border: '1.5px dashed rgba(34,197,94,0.45)', color: '#22c55e',
      }}>
      <Camera size={28} />
      {label}
      <span className="text-[12px] font-medium" style={{ color: 'var(--color-text-muted)' }}>
        Scatta o scegli
      </span>
    </button>
  )
}

/**
 * «Altri dati»: i campi che con i guanti non si compilano. Chiuso dice
 * cosa c'è dentro (`summary`), così non serve aprirlo per controllare.
 */
export function MoreFields({ open, onToggle, summary, children }) {
  const haptic = useHaptic()
  return (
    <div>
      <button type="button" aria-expanded={open}
        onClick={() => { haptic.light(); onToggle() }}
        className="w-full flex items-center gap-3 text-left active:bg-surface-3 transition-colors"
        style={{ minHeight: 64, padding: '0 16px', borderRadius: 16, background: 'var(--color-surface-2)' }}>
        <span className="flex-1 min-w-0">
          <span className="block text-[16px] font-bold text-themed">Altri dati</span>
          <span className="block text-[13px] text-faint truncate" style={{ marginTop: 2 }}>
            {summary || 'Costruttore, modello, matricola, anno, note'}
          </span>
        </span>
        <ChevronDown size={22} className="text-muted shrink-0"
          style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
      </button>
      {open && <div className="flex flex-col gap-5" style={{ marginTop: 20 }}>{children}</div>}
    </div>
  )
}
