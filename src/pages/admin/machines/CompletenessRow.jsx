import { Image as ImageIcon, Tag, BookOpen, Zap, ShieldCheck, Check, Plus, ChevronRight } from 'lucide-react'
import { machineCompleteness } from '../../../lib/machineCompleteness'
import { GlyphTile } from './FolderGlyph'

/**
 * «Cosa manca» a una macchina: foto, dati di targa, manuale, schema
 * elettrico, certificato CE (lib/machineCompleteness).
 *
 * Ogni voce è un tasto (v5.47): verde col segno di spunta se c'è, ambra
 * tratteggiato col «+» se manca. Un clic porta dove si completa: la
 * cartella giusta della Documentazione, o «Modifica» per i dati di targa.
 *
 * - variant="row" (card dell'elenco): cinque tasti, il conto «2/5» e la
 *   riga «Mancano: Targa · Schema · CE», da leggere senza passare sopra.
 * - variant="list" (scheda): l'elenco con nome, barra di avanzamento e
 *   «Aggiungi» accanto a quello che manca.
 */

const ICONS = { foto: ImageIcon, targa: Tag, manuale: BookOpen, schema: Zap, ce: ShieldCheck }
const OK = 'var(--color-success)'
const TODO = 'var(--color-warning)'
const MONO = 'JetBrains Mono, monospace'

const actionLabel = (item) => (item.folder ? 'carica' : 'compila')
const titleFor = (item, clickable) => (item.ok
  ? `${item.label}: c'è${clickable && item.folder ? ' — apri la cartella' : ''}`
  : `Manca: ${item.label}${clickable ? ` — clic e ${actionLabel(item)}` : ''}`)

function Badge({ ok }) {
  const Icon = ok ? Check : Plus
  return (
    <span className="absolute inline-flex items-center justify-center rounded-full"
      style={{ top: -5, right: -5, width: 14, height: 14, background: ok ? OK : TODO, color: '#0b0f0d', boxShadow: '0 0 0 2px var(--color-card)' }}>
      <Icon size={9} strokeWidth={3.2} />
    </span>
  )
}

function ItemButton({ item, size, onItemClick }) {
  const color = item.ok ? OK : TODO
  const title = titleFor(item, !!onItemClick)
  const tile = (
    <span className="relative inline-flex">
      <GlyphTile icon={ICONS[item.id]} color={color} size={size} dashed={!item.ok}
        style={item.ok ? undefined : { background: 'transparent' }} />
      <Badge ok={item.ok} />
    </span>
  )
  if (!onItemClick) return <span title={title} aria-label={title} style={{ lineHeight: 0 }}>{tile}</span>
  return (
    <button type="button" title={title} aria-label={title}
      onClick={(e) => { e.stopPropagation(); onItemClick(item) }}
      className="press-scale rounded-lg transition-[filter] hover:brightness-125 focus-visible:outline-2"
      style={{ lineHeight: 0, outlineColor: color, outlineOffset: 2 }}>
      {tile}
    </button>
  )
}

function Count({ done, total }) {
  const complete = done === total
  return (
    <span className="text-[12px] font-semibold"
      title={complete ? 'Scheda completa' : `${total - done} cose da completare`}
      style={{ fontFamily: MONO, color: complete ? OK : done <= 1 ? TODO : 'var(--color-text-muted)' }}>
      {done}/{total}
    </span>
  )
}

export default function CompletenessRow({ machine, variant = 'row', size = 30, onItemClick }) {
  const { items, done, total } = machineCompleteness(machine)
  const complete = done === total
  const missing = items.filter(i => !i.ok)

  if (variant === 'list') {
    return (
      <div className="rounded-2xl border border-token flex flex-col" style={{ padding: 10, gap: 8, background: 'var(--color-surface-1)' }}>
        <div className="flex items-center justify-between" style={{ padding: '0 2px' }}>
          <span className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: 'var(--color-text-faint)' }}>Scheda completa</span>
          <Count done={done} total={total} />
        </div>
        <div className="rounded-full overflow-hidden" style={{ height: 4, background: 'var(--color-surface-3)' }}>
          <div style={{ width: `${(done / total) * 100}%`, height: '100%', background: complete ? OK : TODO, transition: 'width .3s' }} />
        </div>
        <div className="flex flex-col" style={{ gap: 2 }}>
          {items.map(item => {
            const color = item.ok ? OK : TODO
            const title = titleFor(item, !!onItemClick)
            const Row = onItemClick ? 'button' : 'div'
            return (
              <Row key={item.id} type={onItemClick ? 'button' : undefined} title={title} aria-label={title}
                onClick={onItemClick ? () => onItemClick(item) : undefined}
                className={`flex items-center text-left rounded-lg transition-colors ${onItemClick ? 'hover:bg-white/5 focus-visible:outline-2' : ''}`}
                style={{ gap: 10, padding: '5px 6px', outlineColor: color }}>
                <GlyphTile icon={ICONS[item.id]} color={color} size={28} dashed={!item.ok}
                  style={item.ok ? undefined : { background: 'transparent' }} />
                <span className="flex-1 min-w-0 truncate text-[12.5px]"
                  style={{ color: item.ok ? 'var(--color-text)' : 'var(--color-text-secondary)', fontWeight: item.ok ? 500 : 400 }}>
                  {item.label}
                </span>
                {item.ok ? (
                  <Check size={15} strokeWidth={2.6} style={{ color: OK }} />
                ) : (
                  <span className="inline-flex items-center text-[11px] font-semibold" style={{ gap: 2, color: TODO }}>
                    {item.folder ? 'Aggiungi' : 'Compila'} <ChevronRight size={13} />
                  </span>
                )}
              </Row>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col" style={{ gap: 7 }}>
      <div className="flex items-center" style={{ gap: 8, paddingTop: 4 }}>
        {items.map(item => <ItemButton key={item.id} item={item} size={size} onItemClick={onItemClick} />)}
        <span style={{ marginLeft: 2 }}><Count done={done} total={total} /></span>
      </div>
      <p className="text-[11px] truncate" style={{ color: complete ? OK : 'var(--color-text-muted)' }}>
        {complete ? 'Scheda completa' : (
          <>Manca{missing.length === 1 ? '' : 'no'}: <span style={{ color: TODO, fontWeight: 600 }}>{missing.map(i => i.short).join(' · ')}</span></>
        )}
      </p>
    </div>
  )
}
