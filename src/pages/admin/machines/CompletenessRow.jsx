import { Icon3D } from '../../../components/icons/Icon3D'
import { machineCompleteness } from '../../../lib/machineCompleteness'

/**
 * La riga «cosa manca» di una macchina: cinque icone 3D, accese se la
 * voce c'è, spente (grigie) se manca, e il conto «3/5».
 *
 * Con `onItemClick` ogni icona è un tasto che porta dove si completa
 * (la cartella giusta, o «Modifica» per i dati di targa).
 */
export default function CompletenessRow({ machine, size = 24, onItemClick, compact = false }) {
  const { items, done, total } = machineCompleteness(machine)
  const complete = done === total

  return (
    <div className="flex items-center" style={{ gap: compact ? 4 : 6 }}>
      {items.map(item => {
        const title = `${item.label}: ${item.ok ? 'c\'è' : 'manca'}${!item.ok && onItemClick ? ' — clic per aggiungere' : ''}`
        const icon = (
          <Icon3D name={item.icon} size={size} alt={title}
            style={item.ok ? undefined : { filter: 'grayscale(1)', opacity: 0.32 }} />
        )
        return onItemClick ? (
          <button key={item.id} type="button" title={title}
            onClick={(e) => { e.stopPropagation(); onItemClick(item) }}
            className="press-scale rounded-lg transition-colors hover:bg-white/5"
            style={{ padding: 2, lineHeight: 0 }}>
            {icon}
          </button>
        ) : (
          <span key={item.id} title={title} style={{ lineHeight: 0 }}>{icon}</span>
        )
      })}
      <span className="text-[11px] font-semibold"
        title={complete ? 'Scheda completa' : `${total - done} cose da completare`}
        style={{
          marginLeft: 4,
          fontFamily: 'JetBrains Mono, monospace',
          color: complete ? 'var(--color-success)' : done <= 1 ? 'var(--color-warning)' : 'var(--color-text-muted)',
        }}>
        {done}/{total}
      </span>
    </div>
  )
}
