/**
 * MachineDocsTab — Targhetta e documenti
 *
 * Manuale, schemi, dichiarazione CE: quello che serve avere in mano
 * davanti alla macchina. In cima la targhetta (`NameplateCard`):
 * costruttore, matricola, anno, dati di targa e la foto da ingrandire.
 * Fino alla v5.39 stava in fondo come «Scheda tecnica», sotto i file, e
 * con quattro PDF non si vedeva.
 *
 * Le foto promosse in galleria vivono in `machines.attachments` come
 * categoria `foto`: qui sono escluse, perché sotto questo elenco la
 * scheda macchina mostra già la galleria (v5.38, il tab Foto non c'è più).
 *
 * v5.38 — I file sono in ordine di urgenza davanti alla macchina: prima
 * gli schemi elettrici, poi i manuali, poi il resto. Con più di tre file
 * compaiono le chip per cartella ("Schemi elettrici · 4"): il disegno del
 * quadro si apre in due tocchi anche quando la macchina ha trenta PDF.
 *
 * Si carica dal tasto Carica in fondo alla scheda, che c'è in ogni tab:
 * una riga «Carica documento» qui sotto ne era il doppione a un dito di
 * distanza.
 *
 * v5.41 — il documento si apre toccando il nome; il tasto 56×56 a destra
 * lo condivide (link, col foglio del telefono).
 *
 * v5.42 — a sinistra di ogni documento la figura 3D della sua cartella
 * (schema elettrico, manuale, certificato…): si riconosce prima del nome.
 *
 * Misure guanti: righe da 88px, tasto condividi 56×56 staccato dalla
 * riga, chip da 56px.
 */

import { useMemo, useState } from 'react'
import { FileText, Image as ImageIcon, Film, Zap } from 'lucide-react'
import { timeAgo } from '../../lib/constants'
import { categoryLabel } from '../../lib/machineDocCategories'
import { TabHeading, TabEmptyFrame, ShareDocButton } from './MachineTabParts'
import { CategoryIcon3D } from '../icons/Icon3D'
import NameplateCard from './NameplateCard'
import { padX, padRow } from './machineTabs'
import { EmptyState } from '../ui'
import { useHaptic } from '../../hooks/useHaptic'

// Prima quello che si cerca con la macchina ferma davanti.
const CATEGORY_ORDER = [
  'schema_elettrico', 'manuale_manutenzione', 'manuale_uso', 'scheda_tecnica',
  'certificato', 'intervento_esterno', 'contratto_manutenzione',
]
const rank = (c) => {
  const i = CATEGORY_ORDER.indexOf(c)
  return i === -1 ? CATEGORY_ORDER.length : i
}

const TYPE_META = {
  pdf: { icon: FileText, color: '#ef4444' },
  image: { icon: ImageIcon, color: '#8b5cf6' },
  video: { icon: Film, color: '#3ddc84' },
}

export default function MachineDocsTab({ machine, attachments, canUpload = false, onEditMachine = null }) {
  const haptic = useHaptic()
  const [cat, setCat] = useState(null)

  const allDocuments = useMemo(() => (attachments || machine.attachments || [])
    .filter(a => a.category !== 'foto')
    .map((a, i) => ({ a, i }))
    .sort((x, y) => rank(x.a.category) - rank(y.a.category) || y.i - x.i)
    .map(x => x.a), [attachments, machine.attachments])

  const folders = useMemo(() => {
    const counts = {}
    for (const a of allDocuments) counts[a.category || 'altro'] = (counts[a.category || 'altro'] || 0) + 1
    return Object.entries(counts).sort(([x], [y]) => rank(x) - rank(y))
  }, [allDocuments])

  const showChips = allDocuments.length > 3 && folders.length > 1
  const documents = cat ? allDocuments.filter(a => (a.category || 'altro') === cat) : allDocuments

  return (
    <div>
      <NameplateCard machine={machine} onEdit={onEditMachine} />
      {documents.length === 0 ? (
        <>
          <TabEmptyFrame>
            <EmptyState
              icon={<FileText size={44} style={{ margin: '0 auto' }} className="text-faint" />}
              title="Nessun documento"
              subtitle={canUpload
                ? 'Manuale, schemi, dichiarazione CE: caricali col tasto Carica qui sotto.'
                : 'Manuale, schemi, dichiarazione CE: quello che serve avere in mano davanti alla macchina.'}
            />
          </TabEmptyFrame>
        </>
      ) : (
        <>
          {showChips && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar" style={{ ...padX, paddingTop: '4vw' }}>
              {[[null, allDocuments.length], ...folders].map(([id, n]) => {
                const selected = cat === id
                const electric = id === 'schema_elettrico'
                return (
                  <button key={id || 'all'} type="button" aria-pressed={selected}
                    onClick={() => { haptic.light(); setCat(id) }}
                    className="shrink-0 flex items-center gap-2 press-scale transition-colors"
                    style={{
                      minHeight: 56, padding: '0 16px', borderRadius: 16, fontSize: 15, fontWeight: 700,
                      whiteSpace: 'nowrap',
                      background: selected ? 'var(--color-primary)' : 'var(--color-surface-2)',
                      color: selected ? '#fff' : (electric ? '#facc15' : 'var(--color-text-secondary)'),
                    }}>
                    {electric && <Zap size={18} />}
                    {id ? categoryLabel(id) : 'Tutti'}
                    <span className="font-mono text-[12px]" style={{ opacity: 0.75 }}>{n}</span>
                  </button>
                )
              })}
            </div>
          )}
          <TabHeading>
            Documenti · {documents.length}{cat ? ` · ${categoryLabel(cat)}` : ''}
          </TabHeading>
          {documents.map((a, i) => {
            const meta = a.category === 'schema_elettrico'
              ? { icon: Zap, color: '#facc15' }
              : (TYPE_META[a.type] || TYPE_META.pdf)
            const Icon = meta.icon
            return (
              <div
                key={a.url || i}
                className="flex items-center gap-[3.5vw] border-t"
                style={{ minHeight: 88, paddingLeft: '4vw', paddingRight: '2vw', borderColor: 'var(--color-border-subtle)' }}
              >
                {/* v5.42: la figura 3D della cartella; senza cartella nota
                    resta l'icona del tipo di file. */}
                <CategoryIcon3D
                  category={a.category}
                  size={48}
                  fallback={(
                    <span
                      className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
                      style={{ background: meta.color + '22' }}
                    >
                      <Icon size={24} style={{ color: meta.color }} />
                    </span>
                  )}
                />
                <a
                  href={a.url}
                  target="_blank"
                  rel="noopener"
                  className="flex-1 min-w-0"
                  style={padRow}
                >
                  <p className="text-[18px] font-medium text-themed break-words">{a.name}</p>
                  {/* Il componente prima della categoria: davanti alla macchina
                      la domanda è "di che pezzo è questo manuale", non "in che
                      cartella sta". */}
                  {a.component_name && (
                    <p className="text-[13px] font-semibold truncate" style={{ marginTop: 4, color: '#22d3ee' }}>
                      {a.component_name}
                    </p>
                  )}
                  <p className="font-mono text-[11px] uppercase tracking-wider text-faint truncate" style={{ marginTop: 6 }}>
                    {(a.type || 'file').toUpperCase()}
                    {a.category && a.category !== a.type ? ` · ${categoryLabel(a.category)}` : ''}
                    {a.uploaded_at ? ` · ${timeAgo(a.uploaded_at)}` : ''}
                  </p>
                </a>
                <ShareDocButton machine={machine} doc={a} />
              </div>
            )
          })}
          <div className="border-b" style={{ borderColor: 'var(--color-border-subtle)' }} />
        </>
      )}

      {machine.description && (
        <p
          className="card-elevated rounded-2xl text-base text-secondary leading-relaxed"
          style={{ margin: '4vw', padding: '3.5vw 4vw' }}
        >
          {machine.description}
        </p>
      )}
    </div>
  )
}
