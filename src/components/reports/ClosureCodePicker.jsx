/**
 * ClosureCodePicker — la chiusura a pulsanti: causa, azione, ore (v5.49).
 *
 * Tre righe di pulsanti grandi, da toccare coi guanti: niente da scrivere.
 * I codici e le etichette vivono in `lib/closureCodes.js`; qui solo la
 * scelta. Chi chiama tiene lo stato e riceve le modifiche come patch:
 *   onChange({ causeCode }) · onChange({ actionCode }) · onChange({ hours })
 * `hours` è una stringa, come negli input numerici che sostituisce.
 *
 * `suggested`: i pulsanti proposti dal vocale o dal testo dettato. Si
 * vedono preselezionati con la scritta «proposto»: un tocco li conferma o
 * li cambia.
 *
 * Solo CSS vars: compare nei fogli scuri del dettaglio mobile (dentro
 * D_VARS), nella scheda macchina, nella chiusura vocale e nel modal admin.
 * `compact` per il desktop: pulsanti più bassi, tre per riga.
 *
 * `ClosureAnalysisBox` (export con nome): la riga di analisi chiesta solo
 * per le macchine critiche e per il guasto che si ripete.
 */
import { useState } from 'react'
import { AlertTriangle, Sparkles } from 'lucide-react'
import { CLOSURE_CAUSES, CLOSURE_ACTIONS, CLOSURE_HOURS, hoursChip } from '../../lib/closureCodes'
import { formatDate } from '../../lib/constants'

function SectionLabel({ children, required }) {
  return (
    <div style={{
      fontSize: 11, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase',
      color: 'var(--color-text-muted)', marginBottom: 6,
    }}>
      {children}{required ? ' *' : ''}
    </div>
  )
}

function ChoiceButton({ active, color, label, hint, proposed, onClick, compact, disabled }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      disabled={disabled}
      className="press-scale"
      style={{
        minHeight: compact ? 40 : 52,
        padding: compact ? '6px 10px' : '8px 10px',
        borderRadius: compact ? 10 : 12,
        textAlign: 'left',
        cursor: disabled ? 'default' : 'pointer',
        border: `1.5px solid ${active ? color : 'var(--color-border)'}`,
        background: active ? `${color}26` : 'transparent',
        color: 'var(--color-text)',
        display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 2,
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: compact ? 13 : 14, fontWeight: active ? 700 : 600, lineHeight: 1.2 }}>
        <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: color, flexShrink: 0, opacity: active ? 1 : 0.55 }} />
        {label}
      </span>
      {(proposed || (hint && !compact)) && (
        <span style={{ fontSize: 11, lineHeight: 1.25, color: proposed ? color : 'var(--color-text-faint)', display: 'flex', alignItems: 'center', gap: 3 }}>
          {proposed ? <><Sparkles size={10} /> proposto</> : hint}
        </span>
      )}
    </button>
  )
}

export default function ClosureCodePicker({
  causeCode = null, actionCode = null, hours = '',
  onChange, suggested = null, requireHours = true, showHours = true,
  compact = false, disabled = false,
}) {
  // «Altro» per le ore: aperto se il valore salvato non è uno dei pulsanti
  // (1.5, 6…). Toccare un pulsante lo richiude.
  const [hoursOther, setHoursOther] = useState(() => hours !== '' && hours != null && !hoursChip(hours))
  const cols = compact ? 'repeat(3, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 12 : 14 }}>
      <div>
        <SectionLabel required>Causa</SectionLabel>
        <div role="radiogroup" aria-label="Causa del guasto" style={{ display: 'grid', gridTemplateColumns: cols, gap: 8 }}>
          {CLOSURE_CAUSES.map(c => (
            <ChoiceButton key={c.code}
              active={causeCode === c.code} color={c.color} label={c.label} hint={c.hint}
              proposed={causeCode === c.code && suggested?.cause === c.code}
              onClick={() => onChange({ causeCode: c.code })}
              compact={compact} disabled={disabled} />
          ))}
        </div>
      </div>

      <div>
        <SectionLabel required>Cosa hai fatto</SectionLabel>
        <div role="radiogroup" aria-label="Azione fatta" style={{ display: 'grid', gridTemplateColumns: cols, gap: 8 }}>
          {CLOSURE_ACTIONS.map(a => (
            <ChoiceButton key={a.code}
              active={actionCode === a.code} color={a.color} label={a.label}
              proposed={actionCode === a.code && suggested?.action === a.code}
              onClick={() => onChange({ actionCode: a.code })}
              compact={compact} disabled={disabled} />
          ))}
        </div>
      </div>

      {showHours && (
        <div>
          <SectionLabel required={requireHours}>Ore di lavoro</SectionLabel>
          <div role="radiogroup" aria-label="Ore di lavoro" style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 6 }}>
            {CLOSURE_HOURS.map(h => {
              const active = !hoursOther && hoursChip(hours)?.value === h.value
              return (
                <ChoiceButton key={h.value}
                  active={active} color="#10b981" label={h.label}
                  onClick={() => { setHoursOther(false); onChange({ hours: String(h.value) }) }}
                  compact disabled={disabled} />
              )
            })}
            <ChoiceButton
              active={hoursOther} color="#10b981" label="Altro"
              onClick={() => {
                setHoursOther(true)
                // Il valore del pulsante non vale come «altro»: si riscrive.
                if (hoursChip(hours)) onChange({ hours: '' })
              }}
              compact disabled={disabled} />
          </div>
          {hoursOther && (
            <input
              type="number" inputMode="decimal" step="0.5" min="0"
              value={hours}
              onChange={e => onChange({ hours: e.target.value })}
              placeholder="Ore, es. 1.5 o 6"
              autoFocus
              aria-label="Ore di lavoro"
              disabled={disabled}
              style={{
                marginTop: 8, width: '100%', padding: '10px 12px', borderRadius: 10,
                border: '1px solid var(--color-border)', background: 'transparent',
                color: 'var(--color-text)', fontSize: 14, fontFamily: 'inherit',
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}

/**
 * La riga di analisi: un riquadro ambra che dice perché la si chiede, e il
 * campo. `analysis` viene da `analysisRequirement` (lib/closureCodes.js).
 * `dictate`: il tasto per dettarla (DictateButton), se chi chiama ce l'ha.
 */
export function ClosureAnalysisBox({ analysis, value, onChange, dictate = null, disabled = false }) {
  if (!analysis) return null
  const prev = analysis.previous
  return (
    <div style={{
      padding: 10, borderRadius: 12,
      background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.35)',
      display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <AlertTriangle size={15} style={{ color: '#f59e0b', flexShrink: 0, marginTop: 1 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text)' }}>{analysis.title}</div>
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.35, marginTop: 2 }}>
            {prev
              ? <>Ultima volta {formatDate(prev.closed_at)}{prev.display_id ? ` (${prev.display_id})` : ''}. Una riga sul perché si ripete *</>
              : <>Una riga sul perché è successo *</>}
          </div>
        </div>
        {dictate}
      </div>
      <textarea
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={analysis.placeholder}
        rows={2}
        disabled={disabled}
        aria-label={analysis.title}
        style={{
          width: '100%', padding: '9px 11px', borderRadius: 10, resize: 'none',
          border: '1px solid rgba(245,158,11,0.45)', background: 'transparent',
          color: 'var(--color-text)', fontSize: 14, fontFamily: 'inherit',
        }}
      />
    </div>
  )
}
