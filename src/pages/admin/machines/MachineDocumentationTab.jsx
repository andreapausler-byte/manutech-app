import { useState, useEffect, useRef, useMemo } from 'react'
import {
  Camera, FileText, Plus, Trash2, ExternalLink, Save, X,
  BookOpen, Wrench, Image as ImageIcon, Building,
  ShieldCheck, Sparkles, Loader2, FileSignature,
  Search, Folder, Upload, MessageCircle,
  Star, LayoutGrid, List, Download,
  AlertTriangle, CalendarClock, Play, Package, Zap, Pencil, Check,
} from 'lucide-react'
import { db } from '../../../lib/supabase'
import { timeAgo, formatDate } from '../../../lib/constants'
import { galleryFileName } from '../../../lib/mediaFile'
import { MACHINE_DOC_CATEGORIES } from '../../../lib/machineDocCategories'
import MediaLightbox from '../../../components/media/MediaLightbox'
import { CategoryIcon3D, Upload3D } from '../../../components/icons/Icon3D'

// Font Barlow Condensed per i titoli display (squadrati, industriali)
const F_DISPLAY = "'Barlow Condensed', system-ui, sans-serif"
const F_MONO = "'DM Mono', 'JetBrains Mono', ui-monospace, monospace"
// Gold accent (e0a82e) — tab attiva, linguetta cartelle, accenti
const GOLD = '#e0a82e'
// Ciano: il colore dei componenti in tutta la scheda macchina. Un file
// archiviato sotto un pezzo resta un file del macchinario — la pastiglia
// dice solo dove è archiviato, non dove vive.
const COMPONENT_CYAN = '#22d3ee'

// Aspetto delle cartelle: id, label e desc vengono da
// `lib/machineDocCategories`, che è la stessa lista che il mobile usa
// per caricare dal campo e che la RPC add_machine_attachment valida
// lato server. Qui restano solo icona, colori e campo istruzioni.
const CATEGORY_LOOK = {
  foto: { icon: ImageIcon, frontColor: '#5b8eff', backColor: '#3b6ad9' },
  scheda_tecnica: { icon: FileText, frontColor: '#e0a82e', backColor: '#b58220' },
  schema_elettrico: { icon: Zap, frontColor: '#facc15', backColor: '#b8930b' },
  manuale_uso: { icon: BookOpen, frontColor: '#3ddc84', backColor: '#2aa564',
    instructionsField: 'usage_instructions', instructionsPlaceholder: "Aggiungi istruzioni d'uso..." },
  manuale_manutenzione: { icon: Wrench, frontColor: '#ff8a3d', backColor: '#cc5e1d',
    instructionsField: 'maintenance_instructions', instructionsPlaceholder: 'Aggiungi istruzioni di manutenzione...' },
  intervento_esterno: { icon: Building, frontColor: '#8b6ff5', backColor: '#6a52c4' },
  contratto_manutenzione: { icon: FileSignature, frontColor: '#e85d75', backColor: '#a73a4d' },
  certificato: { icon: ShieldCheck, frontColor: '#5dd3b8', backColor: '#36a187' },
}
const CATEGORIES = MACHINE_DOC_CATEGORIES.map(c => ({ ...c, ...CATEGORY_LOOK[c.id] }))
// Cartella virtuale: i file con una categoria che non esiste (il vecchio
// modulo «Modifica macchina» li salvava come «pdf» o «video»). Prima non
// si vedevano da nessuna parte; qui si vedono e si spostano.
export const UNFILED = '__senza_cartella'
const UNFILED_CATEGORY = {
  id: UNFILED, label: 'Senza cartella', desc: 'Scegli la cartella dall\'anteprima a destra',
  icon: AlertTriangle, frontColor: '#f59e0b', uploadType: null,
}
const CATEGORY_BY_ID = { ...Object.fromEntries(CATEGORIES.map(c => [c.id, c])), [UNFILED]: UNFILED_CATEGORY }
// La cartella in cui un file si vede: la sua, le foto vecchie senza
// categoria in Galleria, tutto il resto in «Senza cartella».
const folderOf = (a) => {
  const id = a.category || (a.type === 'image' ? 'foto' : null)
  return id && CATEGORY_LOOK[id] ? id : UNFILED
}

// Origine dei media che non sono (ancora) attachments: arrivano dal feed
// della macchina — chat di segnalazione, allegati del ticket, log di
// manutenzione, interventi. Stessi colori della galleria mobile.
const SOURCE_META = {
  chat:         { label: 'Chat',         icon: MessageCircle, color: '#00d4ff' },
  segnalazione: { label: 'Segnalazione', icon: AlertTriangle, color: '#ffaa2c' },
  manutenzione: { label: 'Manutenzione', icon: Wrench,        color: '#3ddc84' },
  intervento:   { label: 'Intervento',   icon: CalendarClock, color: '#8b6ff5' },
  scheda:       { label: 'Scheda',       icon: ImageIcon,     color: '#8b96a8' },
  componente:   { label: 'Componente',   icon: Package,       color: COMPONENT_CYAN },
}

// ──────────────────────────────────────────────────────────────
// AiBar: banner compatto in 1 riga (icona · testo · stats · bottone)
// ──────────────────────────────────────────────────────────────
function AiBar({ machineId, reindexing, totalFiles, indexedFiles, onOpenAssistant }) {
  const [stats, setStats] = useState(null)
  const prevReindexing = useRef(reindexing)

  const fetchStats = () => {
    if (!machineId) return Promise.resolve(null)
    return db.getKnowledgeStats(machineId).then(s => { setStats(s); return s })
  }
  useEffect(() => {
    if (!machineId) return
    let cancelled = false
    db.getKnowledgeStats(machineId).then(s => { if (!cancelled) setStats(s) })
    return () => { cancelled = true }
  }, [machineId])
  useEffect(() => {
    const wasReindexing = prevReindexing.current
    prevReindexing.current = reindexing
    if (!wasReindexing || reindexing || !machineId) return
    let cancelled = false
    const timers = []
    fetchStats()
    timers.push(setTimeout(() => { if (!cancelled) fetchStats() }, 2000))
    timers.push(setTimeout(() => { if (!cancelled) fetchStats() }, 5000))
    return () => { cancelled = true; timers.forEach(clearTimeout) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reindexing, machineId])

  const chunks = stats?.chunks || 0

  return (
    <div className="grid items-center gap-3 mb-2.5! px-3! py-2.5!"
      style={{
        gridTemplateColumns: 'auto 1fr auto auto',
        background: 'linear-gradient(90deg, rgba(139,111,245,0.12), rgba(42,157,110,0.05))',
        border: '1px solid rgba(139,111,245,0.30)',
        borderLeft: '3px solid #8b6ff5',
        borderRadius: 2,
      }}>
      <div className="w-[30px] h-[30px] grid place-items-center"
        style={{ background: 'linear-gradient(135deg, #8b6ff5, #5b8eff)' }}>
        {reindexing
          ? <Loader2 size={14} className="text-white animate-spin" />
          : <Sparkles size={14} className="text-white" />}
      </div>
      <div className="min-w-0">
        <div className="text-[13px] font-semibold uppercase tracking-wide leading-tight"
          style={{ fontFamily: F_DISPLAY, color: 'var(--color-text)' }}>
          {reindexing ? 'Biblioteca AI · indicizzazione' : 'Biblioteca AI'}
        </div>
        <div className="text-[10px] mt-0.5! leading-snug truncate" style={{ color: 'var(--color-text-muted)' }}>
          {reindexing
            ? "Estrazione testo + embedding in corso…"
            : "Chiedi qualsiasi cosa sul macchinario — manuali e contratti letti in tempo reale."}
        </div>
      </div>
      <div className="hidden md:flex gap-3.5 px-1.5! pl-3.5!"
        style={{ borderLeft: '1px solid var(--color-border)' }}>
        {[
          { val: indexedFiles, lbl: 'Indicizzati' },
          { val: chunks, lbl: 'Estratti' },
          { val: totalFiles, lbl: 'File' },
        ].map(s => (
          <div key={s.lbl} className="text-center">
            <div className="text-lg font-semibold leading-none" style={{ fontFamily: F_DISPLAY, color: '#8b6ff5' }}>{s.val}</div>
            <div className="text-[8px] uppercase tracking-widest mt-0.5!"
              style={{ fontFamily: F_MONO, color: 'var(--color-text-muted)' }}>{s.lbl}</div>
          </div>
        ))}
      </div>
      <button
        onClick={onOpenAssistant}
        disabled={!onOpenAssistant}
        className="flex items-center gap-1.5 px-3! py-1.5! text-[11px] font-semibold uppercase tracking-wider text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        style={{ background: '#8b6ff5', fontFamily: F_DISPLAY, borderRadius: 2 }}
        onMouseEnter={(e) => { if (onOpenAssistant) e.currentTarget.style.background = '#9a7eff' }}
        onMouseLeave={(e) => { if (onOpenAssistant) e.currentTarget.style.background = '#8b6ff5' }}
        title={onOpenAssistant ? "Vai all'Assistente AI" : 'Assistente non disponibile in questo contesto'}>
        <MessageCircle size={11} />
        Chiedi
      </button>
    </div>
  )
}

// ──────────────────────────────────────────────────────────────
// FolderCard COMPATTA: padding 11px, min-h 118px, icona 42×32
// ──────────────────────────────────────────────────────────────
function FolderCard({ category, items, extraCount = 0, onClick, onDropFiles }) {
  const empty = items.length === 0 && extraCount === 0
  const indexed = items.filter(a => a.type === 'pdf').length
  const lastUploaded = items.reduce((latest, a) => {
    if (!a.uploaded_at) return latest
    if (!latest) return a.uploaded_at
    return a.uploaded_at > latest ? a.uploaded_at : latest
  }, null)
  const [hovering, setHovering] = useState(false)

  const handleDragOver = (e) => { e.preventDefault(); e.stopPropagation(); setHovering(true) }
  const handleDragLeave = () => setHovering(false)
  const handleDrop = (e) => {
    e.preventDefault(); e.stopPropagation(); setHovering(false)
    const files = Array.from(e.dataTransfer.files || [])
    if (files.length) onDropFiles?.(files, category.id)
  }

  return (
    <button
      onClick={onClick}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative text-left flex flex-col min-h-[132px] transition-all border"
      style={{
        padding: '12px 12px 10px', gap: 8,
        background: hovering ? 'rgba(42,157,110,0.12)' : 'var(--color-surface-1)',
        borderColor: hovering ? 'var(--color-primary)' : empty ? 'var(--color-border)' : category.frontColor + '55',
        borderStyle: empty ? 'dashed' : 'solid',
        borderRadius: 12,
        boxShadow: hovering ? '0 0 0 3px rgba(42,157,110,0.25)' : 'none',
      }}
      onMouseEnter={(e) => { if (!hovering) e.currentTarget.style.background = 'var(--color-surface-2)' }}
      onMouseLeave={(e) => { if (!hovering) e.currentTarget.style.background = 'var(--color-surface-1)' }}
    >
      {/* icona 3D + conteggio; vuota = icona spenta */}
      <div className="flex items-start justify-between">
        <div className="relative shrink-0" style={{ lineHeight: 0 }}>
          <span style={empty ? { filter: 'grayscale(1)', opacity: 0.4, display: 'inline-block' } : { display: 'inline-block' }}>
            <CategoryIcon3D category={category.id} size={46} />
          </span>
          <span className="absolute z-10 text-center text-[10px] font-bold leading-tight"
            style={{
              bottom: -4, right: -8, minWidth: 18, padding: '1px 6px',
              fontFamily: F_MONO,
              background: items.length === 0 ? 'var(--color-surface-3)' : '#2a9d6e',
              color: items.length === 0 ? 'var(--color-text-faint)' : '#061a0e',
              borderRadius: 10,
              boxShadow: items.length === 0 ? 'none' : '0 0 8px rgba(42,157,110,0.4)',
            }}>{items.length}</span>
        </div>
        {indexed > 0 && (
          <span className="inline-flex items-center gap-0.5 text-[8px] uppercase tracking-wide"
            style={{ fontFamily: F_MONO, color: '#8b6ff5' }}>
            <Sparkles size={8} fill="currentColor" /> AI
          </span>
        )}
      </div>

      {/* titolo + descrizione */}
      <div className="min-w-0 flex-1">
        <h3 className="text-[14px] font-semibold uppercase tracking-tight leading-tight truncate"
          style={{ fontFamily: F_DISPLAY, color: empty ? 'var(--color-text-muted)' : 'var(--color-text)' }}>
          {category.label}
        </h3>
        <p className="text-[10px] leading-snug line-clamp-2" style={{ marginTop: 2, color: 'var(--color-text-muted)' }}>{category.desc}</p>
      </div>

      {/* footer */}
      <div className="flex items-center justify-between text-[9px] uppercase tracking-wide"
        style={{ paddingTop: 6, fontFamily: F_MONO, color: 'var(--color-text-faint)', borderTop: '1px dashed var(--color-border)' }}>
        {empty
          ? <><span>Vuota</span><span style={{ color: 'var(--color-primary-light, #3db685)' }}>+ Carica</span></>
          : (
            <>
              <span>{lastUploaded ? `Agg. ${timeAgo(lastUploaded)}` : `${items.length} file`}</span>
              {extraCount > 0
                ? <span style={{ color: '#00d4ff' }}>+{extraCount} dal campo</span>
                : <span>{items.length} file</span>}
            </>
          )}
      </div>
    </button>
  )
}

// ──────────────────────────────────────────────────────────────
// FolderChooser: «Dove li metto?» — quando carichi o trascini dalla
// radice della Documentazione, scegli la cartella con la sua figura.
// ──────────────────────────────────────────────────────────────
function FolderChooser({ files, onChoose, onClose }) {
  const hasPdf = (files || []).some(f => f.type === 'application/pdf' || f.name?.toLowerCase().endsWith('.pdf'))
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center animate-fade-in"
      style={{ background: 'rgba(5,8,12,0.72)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}>
      <div className="w-full max-w-[640px] border shadow-2xl"
        style={{ padding: 18, background: 'var(--color-surface-1)', borderColor: 'var(--color-border)', borderRadius: 16 }}
        onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between" style={{ marginBottom: 12, gap: 12 }}>
          <div className="min-w-0">
            <p className="text-[18px] font-semibold uppercase tracking-wide" style={{ fontFamily: F_DISPLAY, color: 'var(--color-text)' }}>
              Dove li metto?
            </p>
            <p className="text-[11px] truncate" style={{ color: 'var(--color-text-muted)' }}>
              {files?.length
                ? `${files.length} file: ${files.slice(0, 3).map(f => f.name).join(', ')}${files.length > 3 ? '…' : ''}`
                : 'Scegli la cartella, poi i file dal computer (anche più di uno).'}
            </p>
          </div>
          <button onClick={onClose} title="Annulla" style={{ padding: 4, color: 'var(--color-text-faint)' }}><X size={16} /></button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4" style={{ gap: 8 }}>
          {CATEGORIES.map(cat => {
            const disabled = cat.id === 'foto' && hasPdf
            return (
              <button key={cat.id} disabled={disabled} onClick={() => onChoose(cat.id)}
                title={disabled ? 'In Galleria Foto vanno solo immagini' : cat.desc}
                className="press-scale flex flex-col items-center text-center border transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                style={{ padding: '12px 8px 10px', gap: 6, borderRadius: 12, background: 'var(--color-surface-2)', borderColor: 'var(--color-border)' }}
                onMouseEnter={(e) => { if (!disabled) e.currentTarget.style.borderColor = cat.frontColor }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }}>
                <CategoryIcon3D category={cat.id} size={48} />
                <span className="text-[12px] font-semibold uppercase leading-tight" style={{ fontFamily: F_DISPLAY, color: 'var(--color-text)' }}>{cat.label}</span>
                <span className="text-[9px] leading-snug line-clamp-2" style={{ color: 'var(--color-text-muted)' }}>{cat.desc}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────────
// InstructionEditor (compatto)
// ──────────────────────────────────────────────────────────────
function InstructionEditor({ value, onSave, placeholder }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(value || '')

  const handleSave = () => { onSave(text.trim() || null); setEditing(false) }

  if (!editing) {
    return value ? (
      <div className="group relative p-3! border"
        style={{ background: 'var(--color-surface-1)', borderColor: 'var(--color-border)', borderRadius: 2 }}>
        <p className="text-[12px] leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--color-text-secondary)' }}>{value}</p>
        <button onClick={() => { setText(value); setEditing(true) }}
          className="absolute top-1.5 right-1.5 p-1! transition-all opacity-0 group-hover:opacity-100"
          style={{ color: 'var(--color-text-faint)' }}>
          <Save size={12} />
        </button>
      </div>
    ) : (
      <button onClick={() => setEditing(true)}
        className="w-full text-left p-3! text-xs border border-dashed transition-all"
        style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-faint)', borderRadius: 2 }}
        onMouseEnter={(e) => e.currentTarget.style.background = 'var(--color-surface-1)'}
        onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
        + {placeholder}
      </button>
    )
  }

  return (
    <div className="space-y-2!">
      <textarea value={text} onChange={e => setText(e.target.value)} placeholder={placeholder} rows={4}
        className="w-full input-field px-2.5! py-2! text-xs resize-none" style={{ borderRadius: 2 }} autoFocus />
      <div className="flex gap-2 justify-end">
        <button onClick={() => setEditing(false)}
          className="flex items-center gap-1 px-2.5! py-1! text-[11px]" style={{ color: 'var(--color-text-faint)' }}>
          <X size={11} /> Annulla
        </button>
        <button onClick={handleSave}
          className="flex items-center gap-1 px-2.5! py-1! text-[11px] font-bold uppercase tracking-wider text-white"
          style={{ background: 'var(--color-primary)', fontFamily: F_DISPLAY, borderRadius: 2 }}>
          <Save size={11} /> Salva
        </button>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────────
// FileRow compatta
// ──────────────────────────────────────────────────────────────
function FileRow({ attachment, onSelect, selected, onToggleFavorite }) {
  const isImage = attachment.type === 'image'
  return (
    <div onClick={() => onSelect(attachment)}
      className="flex items-center gap-2 px-2! py-1.5! cursor-pointer border transition-all group"
      style={{
        background: selected ? 'rgba(42,157,110,0.10)' : 'var(--color-surface-1)',
        borderColor: selected ? 'rgba(42,157,110,0.45)' : 'var(--color-border)',
        borderRadius: 2,
      }}>
      {isImage ? (
        <div className="w-[26px] h-8 overflow-hidden shrink-0 border" style={{ borderColor: 'var(--color-border)' }}>
          <img src={attachment.url} alt="" className="w-full h-full object-cover" loading="lazy" />
        </div>
      ) : (
        <div className="w-6 h-[30px] shrink-0 grid place-items-center text-[8px] font-bold text-white relative"
          style={{ background: '#e03c31', fontFamily: F_MONO }}>
          PDF
          <span className="absolute top-0 right-0 w-1.5 h-1.5"
            style={{ background: 'rgba(255,255,255,0.3)', clipPath: 'polygon(0 0, 100% 0, 100% 100%)' }} />
        </div>
      )}

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <p className="text-[11px] truncate" style={{ color: 'var(--color-text)' }}>{attachment.name}</p>
          {attachment.component_name && (
            <span className="inline-flex items-center gap-0.5 text-[8px] px-1! shrink-0 uppercase tracking-wide max-w-[90px] truncate"
              style={{ fontFamily: F_MONO, color: COMPONENT_CYAN, background: 'rgba(34,211,238,0.12)' }}
              title={`Componente: ${attachment.component_name}`}>
              <Package size={8} /> {attachment.component_name}
            </span>
          )}
          {!isImage && (
            <span className="inline-flex items-center gap-0.5 text-[8px] px-1! shrink-0 uppercase tracking-wide"
              style={{ fontFamily: F_MONO, color: '#8b6ff5' }}>
              <Sparkles size={8} fill="currentColor" /> AI
            </span>
          )}
        </div>
        <p className="text-[9px] mt-px!" style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>
          {attachment.uploaded_by_name || '—'}
          {attachment.uploaded_at && ` · ${timeAgo(attachment.uploaded_at)}`}
        </p>
      </div>

      <button onClick={e => { e.stopPropagation(); onToggleFavorite(attachment) }}
        className="p-1.5! shrink-0"
        style={{ color: attachment.is_favorite ? GOLD : 'var(--color-text-faint)' }}
        title={attachment.is_favorite ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}>
        <Star size={12} fill={attachment.is_favorite ? GOLD : 'none'} />
      </button>
      <a href={attachment.url} target="_blank" rel="noopener" onClick={e => e.stopPropagation()}
        className="p-1.5! shrink-0" style={{ color: 'var(--color-text-faint)' }} title="Apri">
        <ExternalLink size={12} />
      </a>
    </div>
  )
}

// ──────────────────────────────────────────────────────────────
// FieldMediaGrid — le foto che vivono fuori dalla scheda
//
// Chat di segnalazione, allegati del ticket, log di manutenzione e
// interventi: qui l'admin le vede tutte insieme e con un click le
// promuove nella Galleria Foto (diventano attachments veri).
// ──────────────────────────────────────────────────────────────
function FieldMediaGrid({ items, loading, onToggleMedia, onOpenPhoto }) {
  if (loading) {
    return (
      <div className="flex items-center gap-2 px-2.5! py-3! border border-dashed"
        style={{ borderColor: 'var(--color-border)' }}>
        <Loader2 size={12} className="animate-spin" style={{ color: 'var(--color-text-muted)' }} />
        <span className="text-[11px]" style={{ color: 'var(--color-text-muted)' }}>
          Cerco le foto nelle segnalazioni e nelle chat…
        </span>
      </div>
    )
  }

  if (items.length === 0) return null

  return (
    <div className="mt-3!">
      <div className="flex items-center gap-2 mb-1.5!">
        <span className="text-[9px] uppercase tracking-[0.18em]"
          style={{ fontFamily: F_MONO, color: 'var(--color-text-muted)' }}>
          Dal campo · {items.length} {items.length === 1 ? 'file' : 'file'}
        </span>
        <span className="flex-1 h-px" style={{ background: 'var(--color-border)' }} />
        <span className="text-[9px] uppercase tracking-wider"
          style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>
          ★ per tenerle in galleria
        </span>
      </div>

      <div className="grid grid-cols-3 lg:grid-cols-4 gap-2">
        {items.map(item => {
          const meta = SOURCE_META[item.source] || SOURCE_META.scheda
          const SourceIcon = meta.icon
          return (
            <div key={item.url} className="aspect-[4/3] overflow-hidden border relative group cursor-pointer"
              style={{ borderColor: 'var(--color-border)' }}
              onClick={() => item.type === 'video'
                ? window.open(item.url, '_blank', 'noopener')
                : onOpenPhoto?.(item.url)}>
              <img src={item.thumb_url || item.url} alt="" loading="lazy" decoding="async"
                className="w-full h-full object-cover"
                style={{ background: 'var(--color-surface-2)' }} />

              {item.type === 'video' && (
                <span className="absolute inset-0 grid place-items-center pointer-events-none">
                  <span className="w-8 h-8 rounded-full grid place-items-center" style={{ background: 'rgba(0,0,0,0.55)' }}>
                    <Play size={14} className="text-white" fill="currentColor" />
                  </span>
                </span>
              )}

              <span className="absolute top-1.5 left-1.5 flex items-center gap-1 px-1.5! py-0.5! text-[8px] font-bold uppercase tracking-wider"
                style={{ background: 'rgba(0,0,0,0.6)', color: meta.color, fontFamily: F_MONO }}>
                <SourceIcon size={9} /> {meta.label}
              </span>

              <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center gap-1.5">
                <a href={item.url} target="_blank" rel="noopener" onClick={e => e.stopPropagation()}
                  className="p-1.5! rounded-full bg-white/20 hover:bg-white/30 text-white" title="Apri in una scheda">
                  <ExternalLink size={12} />
                </a>
                {onToggleMedia && (
                  <button onClick={(e) => { e.stopPropagation(); onToggleMedia(item) }}
                    className="p-1.5! rounded-full text-white"
                    style={{ background: 'rgba(224,168,46,0.55)' }}
                    title="Aggiungi alla Galleria Foto">
                    <Star size={12} />
                  </button>
                )}
              </div>

              <div className="absolute bottom-0 inset-x-0 px-1.5! py-1! pointer-events-none"
                style={{ background: 'linear-gradient(180deg, transparent, rgba(0,0,0,0.75))' }}>
                <p className="text-[9px] font-medium truncate text-white">{item.source_label || '—'}</p>
                <p className="text-[8px] truncate" style={{ fontFamily: F_MONO, color: 'rgba(255,255,255,0.65)' }}>
                  {item.author_name ? `${item.author_name} · ` : ''}{item.taken_at ? timeAgo(item.taken_at) : ''}
                </p>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────────
// FolderView (compatto)
// ──────────────────────────────────────────────────────────────
function FolderView({ category, items, onUpload, onRemove, onToggleFavorite, sel, onSaveField, onSelect, selectedAttachment, viewMode, fieldMedia = [], fieldMediaLoading = false, onToggleMedia, onOpenPhoto }) {
  const Icon = category.icon
  const isPhotoFolder = category.id === 'foto'
  // «Senza cartella» non si carica: i file si spostano dall'anteprima.
  const canUpload = !!category.uploadType
  const isSel = (a) => selectedAttachment?.url === a.url

  return (
    <div className="space-y-2! animate-fade-in">
      <div className="flex items-center gap-2.5 pb-1!">
        <div className="w-9 h-9 grid place-items-center shrink-0"
          style={{ background: category.frontColor + '22', borderRadius: 2 }}>
          <Icon size={16} style={{ color: category.frontColor }} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold uppercase tracking-wide" style={{ fontFamily: F_DISPLAY, color: 'var(--color-text)' }}>
            {category.label}
          </p>
          <p className="text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
            {items.length} {items.length === 1 ? 'elemento' : 'elementi'} · {category.desc}
          </p>
        </div>
      </div>

      {category.instructionsField && (
        <InstructionEditor
          value={sel[category.instructionsField]}
          onSave={(val) => onSaveField(category.instructionsField, val)}
          placeholder={category.instructionsPlaceholder}
        />
      )}

      {isPhotoFolder ? (
        <div className="grid grid-cols-3 lg:grid-cols-4 gap-2">
          {sel.photo_url && (
            <div className="aspect-[4/3] overflow-hidden border relative group" style={{ borderColor: 'var(--color-border)' }}>
              <img src={sel.photo_url} alt="" className="w-full h-full object-cover" />
              <span className="absolute top-1.5 left-1.5 text-[8px] font-bold text-white px-1.5! py-0.5! uppercase"
                style={{ background: 'var(--color-primary)', fontFamily: F_MONO }}>Principale</span>
              <a href={sel.photo_url} target="_blank" rel="noopener"
                className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 grid place-items-center transition-all">
                <ExternalLink size={16} className="text-white" />
              </a>
            </div>
          )}
          {items.map((photo) => (
            <div key={photo.url} className="aspect-[4/3] overflow-hidden border relative group cursor-pointer"
              style={{ borderColor: 'var(--color-border)' }}
              onClick={() => {
                onSelect(photo)
                if (photo.type === 'video') window.open(photo.url, '_blank', 'noopener')
                else onOpenPhoto?.(photo.url)
              }}>
              <img src={photo.thumb_url || photo.url} alt="" className="w-full h-full object-cover" loading="lazy" />
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center gap-1.5">
                <a href={photo.url} target="_blank" rel="noopener" onClick={e => e.stopPropagation()}
                  className="p-1.5! rounded-full bg-white/20 hover:bg-white/30 text-white">
                  <ExternalLink size={12} />
                </a>
                <button onClick={(e) => { e.stopPropagation(); if (confirm(`Togliere "${photo.name || 'questa foto'}" dalla scheda?`)) onRemove(photo) }}
                  title="Togli dalla scheda"
                  className="p-1.5! rounded-full bg-red-500/40 hover:bg-red-500/60 text-white">
                  <Trash2 size={12} />
                </button>
              </div>
              {photo.type === 'video' && (
                <span className="absolute inset-0 grid place-items-center pointer-events-none">
                  <span className="w-8 h-8 rounded-full grid place-items-center" style={{ background: 'rgba(0,0,0,0.55)' }}>
                    <Play size={14} className="text-white" fill="currentColor" />
                  </span>
                </span>
              )}
              {photo.is_favorite && (
                <Star size={11} fill={GOLD} stroke={GOLD} className="absolute top-1.5 right-1.5" />
              )}
              {photo.promoted_from && (
                <span className="absolute top-1.5 left-1.5 flex items-center gap-1 px-1.5! py-0.5! text-[8px] font-bold uppercase tracking-wider"
                  style={{
                    background: 'rgba(0,0,0,0.6)',
                    color: (SOURCE_META[photo.promoted_from.source] || SOURCE_META.scheda).color,
                    fontFamily: F_MONO,
                  }}>
                  ★ {photo.promoted_from.label || (SOURCE_META[photo.promoted_from.source] || SOURCE_META.scheda).label}
                </span>
              )}
            </div>
          ))}
          <button onClick={() => onUpload(category.uploadType, category.id)}
            className="aspect-[4/3] border-2 border-dashed flex flex-col items-center justify-center transition-all"
            style={{ gap: 4, borderColor: 'var(--color-border)', color: 'var(--color-text-faint)', borderRadius: 8 }}
            onMouseEnter={(e) => e.currentTarget.style.background = 'var(--color-surface-1)'}
            onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
            <Camera size={18} className="opacity-60" />
            <span className="text-[10px] font-medium">Aggiungi foto</span>
            <span className="text-[9px]" style={{ color: 'var(--color-text-faint)' }}>anche più di una</span>
          </button>
        </div>
      ) : null}

      {isPhotoFolder && (
        <FieldMediaGrid items={fieldMedia} loading={fieldMediaLoading} onToggleMedia={onToggleMedia} onOpenPhoto={onOpenPhoto} />
      )}

      {!isPhotoFolder && (viewMode === 'grid' ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
          {items.map((doc, i) => (
            <button key={`${doc.url}-${i}`} onClick={() => onSelect(doc)}
              className="text-left px-2.5! py-2! border transition-all flex flex-col gap-1.5"
              style={{
                background: isSel(doc) ? 'rgba(42,157,110,0.10)' : 'var(--color-surface-1)',
                borderColor: isSel(doc) ? 'rgba(42,157,110,0.45)' : 'var(--color-border)',
                borderRadius: 2,
              }}>
              <div className="flex items-start gap-2">
                <div className="w-6 h-[30px] shrink-0 grid place-items-center text-[8px] font-bold text-white relative"
                  style={{ background: '#e03c31', fontFamily: F_MONO }}>
                  PDF
                  <span className="absolute top-0 right-0 w-1.5 h-1.5"
                    style={{ background: 'rgba(255,255,255,0.3)', clipPath: 'polygon(0 0, 100% 0, 100% 100%)' }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-medium line-clamp-2 leading-tight" style={{ color: 'var(--color-text)' }}>{doc.name}</p>
                </div>
                {doc.is_favorite && <Star size={11} fill={GOLD} stroke={GOLD} className="shrink-0" />}
              </div>
              <p className="text-[8px] uppercase tracking-wide mt-auto! truncate"
                style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>
                {doc.uploaded_by_name || '—'}
                {doc.uploaded_at && ` · ${timeAgo(doc.uploaded_at)}`}
              </p>
            </button>
          ))}
          {canUpload && (
            <button onClick={() => onUpload(category.uploadType, category.id)}
              className="border border-dashed flex flex-col items-center justify-center text-[11px] transition-all"
              style={{ padding: '16px 0', gap: 4, borderColor: 'var(--color-border)', color: 'var(--color-text-faint)' }}>
              <Plus size={14} className="opacity-60" />
              <span>Carica</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-1!">
          {items.length === 0 && (
            <p className="text-[11px] text-center py-4! border border-dashed"
              style={{ color: 'var(--color-text-faint)', borderColor: 'var(--color-border)' }}>
              {category.desc}
            </p>
          )}
          {items.map((doc, i) => (
            <FileRow key={`${doc.url}-${i}`}
              attachment={doc}
              onSelect={onSelect}
              selected={isSel(doc)}
              onToggleFavorite={onToggleFavorite}
            />
          ))}
          {canUpload && (
            <button onClick={() => onUpload(category.uploadType, category.id)}
              className="w-full flex items-center justify-center gap-1.5 border border-dashed text-[11px] transition-all"
              style={{ padding: '9px 0', borderColor: 'var(--color-border)', color: 'var(--color-text-faint)', borderRadius: 8 }}>
              <Plus size={12} /> Carica file (PDF o immagini, anche più di uno)
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

// ──────────────────────────────────────────────────────────────
// PreviewPanel: 280px
// ──────────────────────────────────────────────────────────────
// Nome del file modificabile: un clic sulla matita, Invio salva, Esc annulla.
function EditableName({ value, onSave }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(value || '')
  const save = () => {
    const clean = text.trim()
    if (clean && clean !== value) onSave(clean)
    setEditing(false)
  }
  if (!editing) {
    return (
      <div className="flex items-start" style={{ gap: 6 }}>
        <h3 className="flex-1 text-[14px] font-semibold leading-tight break-words" style={{ fontFamily: F_DISPLAY, color: 'var(--color-text)' }}>
          {value}
        </h3>
        {onSave && (
          <button onClick={() => setEditing(true)} title="Rinomina" style={{ padding: 2, color: 'var(--color-text-faint)' }}>
            <Pencil size={12} />
          </button>
        )}
      </div>
    )
  }
  return (
    <div className="flex items-center" style={{ gap: 4 }}>
      <input value={text} autoFocus maxLength={200}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          // stopPropagation: Esc qui annulla il nome, non chiude la scheda
          if (e.key === 'Enter') { e.preventDefault(); save() }
          if (e.key === 'Escape') { e.stopPropagation(); setText(value || ''); setEditing(false) }
        }}
        className="flex-1 min-w-0 input-field text-[12px]" style={{ padding: '5px 8px', borderRadius: 6 }} />
      <button onClick={save} title="Salva nome" style={{ padding: 4, color: 'var(--color-primary-light, #3db685)' }}><Check size={14} /></button>
    </div>
  )
}

function PreviewPanel({ attachment, onRemove, onToggleFavorite, onClose, components = [], onSetComponent, onSetCategory, onRename }) {
  if (!attachment) {
    return (
      <aside className="hidden lg:flex w-[280px] shrink-0 border-l p-3! flex-col gap-2 max-h-[78vh] overflow-auto"
        style={{ borderColor: 'var(--color-border)' }}>
        <h6 className="text-[9px] uppercase tracking-[0.18em]"
          style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>Anteprima · Selezionato</h6>
        <div className="flex-1 flex flex-col items-center justify-center gap-1.5 p-5! border border-dashed text-center"
          style={{ borderColor: 'var(--color-border)' }}>
          <FileText size={22} style={{ color: 'var(--color-text-faint)' }} />
          <p className="text-[11px] leading-relaxed max-w-[200px]" style={{ color: 'var(--color-text-muted)' }}>
            Seleziona un file per vedere metadati e azioni
          </p>
        </div>
      </aside>
    )
  }

  const isImage = attachment.type === 'image'
  const folder = folderOf(attachment)
  const cat = CATEGORY_BY_ID[folder]
  const initials = (attachment.uploaded_by_name || '?')
    .split(' ').map(s => s[0]?.toUpperCase()).filter(Boolean).slice(0, 2).join('') || '?'

  return (
    <aside className="hidden lg:flex w-[280px] shrink-0 border-l p-3! flex-col gap-2 max-h-[78vh] overflow-auto"
      style={{ borderColor: 'var(--color-border)' }}>
      <div className="flex items-center justify-between">
        <h6 className="text-[9px] uppercase tracking-[0.18em]"
          style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>Anteprima · Selezionato</h6>
        <button onClick={onClose} className="p-0.5!" style={{ color: 'var(--color-text-faint)' }} title="Chiudi">
          <X size={12} />
        </button>
      </div>

      {/* Thumbnail */}
      <div className="aspect-[1.3/1] relative grid place-items-center overflow-hidden border"
        style={{
          background: 'linear-gradient(180deg, var(--color-surface-2), var(--color-surface-0))',
          borderColor: 'var(--color-border)',
        }}>
        {isImage ? (
          <img src={attachment.url} alt="" className="w-full h-full object-cover" />
        ) : (
          <div className="w-[60%] aspect-[0.77] p-2.5! flex flex-col gap-1"
            style={{ background: '#f4f1e8', boxShadow: '0 6px 18px rgba(0,0,0,0.6)', color: '#1a1a1a' }}>
            <div className="text-[7px] font-bold uppercase tracking-wide" style={{ fontFamily: F_DISPLAY, color: '#000' }}>
              {(cat?.label) || 'Documento'}
            </div>
            <div className="h-px my-0.5!" style={{ background: '#000' }} />
            <div className="h-0.5 w-full" style={{ background: '#999' }} />
            <div className="h-0.5 w-4/5" style={{ background: '#999' }} />
            <div className="h-0.5 w-[55%]" style={{ background: '#999' }} />
            <div className="h-0.5 w-full" style={{ background: '#999' }} />
            <div className="h-0.5 w-4/5" style={{ background: '#999' }} />
            <div className="h-1" />
            <div className="h-0.5 w-[55%]" style={{ background: 'var(--color-primary-dark, #1B6B4A)' }} />
            <div className="h-0.5 w-full" style={{ background: '#999' }} />
          </div>
        )}
        <span className="absolute top-1.5 left-1.5 text-[8px] font-bold text-white px-1.5! py-0.5! uppercase tracking-wider"
          style={{ background: isImage ? '#5b8eff' : '#e03c31', fontFamily: F_MONO }}>
          {isImage ? 'IMG' : 'PDF'}
        </span>
      </div>

      {/* Title + pills */}
      <div>
        {/* key: un file diverso o un nome nuovo ripartono da capo */}
        <EditableName key={`${attachment.url}|${attachment.name}`} value={attachment.name}
          onSave={onRename ? (name) => onRename(attachment, name) : null} />
        <div className="flex flex-wrap gap-1 mt-1.5!">
          {!isImage && (
            <span className="text-[8px] px-1.5! py-0.5! uppercase tracking-wider border"
              style={{
                fontFamily: F_MONO, background: 'rgba(139,111,245,0.15)',
                color: '#8b6ff5', borderColor: 'rgba(139,111,245,0.4)',
              }}>⚡ AI</span>
          )}
          <span className="text-[8px] px-1.5! py-0.5! uppercase tracking-wider border"
            style={{
              fontFamily: F_MONO, background: 'var(--color-surface-2)',
              color: 'var(--color-text-muted)', borderColor: 'var(--color-border)',
            }}>{isImage ? 'Immagine' : 'PDF'}</span>
          {attachment.is_favorite && (
            <span className="text-[8px] px-1.5! py-0.5! uppercase tracking-wider border"
              style={{
                fontFamily: F_MONO, background: 'rgba(42,157,110,0.18)',
                color: 'var(--color-primary-light, #3db685)', borderColor: 'var(--color-primary)',
              }}>★ Preferito</span>
          )}
        </div>
      </div>

      {/* Meta grid 2-col compatto */}
      <div className="grid grid-cols-2 gap-x-2.5 gap-y-1.5 py-2! my-1! border-y"
        style={{ borderColor: 'var(--color-border)' }}>
        <div>
          <p className="text-[8px] uppercase tracking-wider" style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>Cartella</p>
          <p className="text-[11px] mt-px!" style={{ color: folder === UNFILED ? '#f59e0b' : 'var(--color-text)' }}>{cat?.label || '—'}</p>
        </div>
        <div>
          <p className="text-[8px] uppercase tracking-wider" style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>Tipo</p>
          <p className="text-[11px] mt-px!" style={{ color: 'var(--color-text)' }}>{isImage ? 'Immagine' : 'PDF'}</p>
        </div>
        <div>
          <p className="text-[8px] uppercase tracking-wider" style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>Caricato</p>
          <p className="text-[11px] mt-px!" style={{ color: 'var(--color-text)' }}>{attachment.uploaded_at ? formatDate(attachment.uploaded_at) : '—'}</p>
        </div>
        <div>
          <p className="text-[8px] uppercase tracking-wider" style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>Quando</p>
          <p className="text-[11px] mt-px!" style={{ color: 'var(--color-text)' }}>{attachment.uploaded_at ? timeAgo(attachment.uploaded_at) : '—'}</p>
        </div>
      </div>

      {/* Cartella: spostare un file non lo ricarica, cambia l'etichetta. */}
      {onSetCategory && (
        <div>
          <p className="text-[8px] uppercase tracking-wider mb-1!" style={{ fontFamily: F_MONO, color: folder === UNFILED ? '#f59e0b' : 'var(--color-text-faint)' }}>
            {folder === UNFILED ? 'Scegli la cartella' : 'Sposta in'}
          </p>
          <select
            value={folder === UNFILED ? '' : folder}
            onChange={e => { if (e.target.value) onSetCategory(attachment, e.target.value) }}
            className="w-full text-[11px] outline-none border"
            style={{
              padding: '6px 8px', borderRadius: 6,
              background: 'var(--color-surface-2)', color: 'var(--color-text)',
              borderColor: folder === UNFILED ? 'rgba(245,158,11,0.6)' : 'var(--color-border)',
            }}>
            {folder === UNFILED && <option value="" disabled>Scegli…</option>}
            {CATEGORIES.map(c => (
              <option key={c.id} value={c.id} disabled={c.id === 'foto' && !isImage}>{c.label}</option>
            ))}
          </select>
        </div>
      )}

      {/* Componente: dove il file è archiviato dentro la macchina.
          Cambiarlo non lo sposta di cartella e non lo toglie dalla
          galleria — resta un file del macchinario. */}
      {components.length > 0 && onSetComponent && (
        <div>
          <p className="text-[8px] uppercase tracking-wider mb-1!" style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>
            Componente
          </p>
          <select
            value={attachment.component_id || ''}
            onChange={e => {
              const comp = components.find(c => c.id === e.target.value) || null
              onSetComponent(attachment, comp)
            }}
            className="w-full text-[11px] px-2! py-1.5! border outline-none"
            style={{
              background: 'var(--color-surface-2)', color: 'var(--color-text)',
              borderColor: attachment.component_id ? 'rgba(34,211,238,0.45)' : 'var(--color-border)',
              borderRadius: 2,
            }}>
            <option value="">Macchinario (nessun componente)</option>
            {components.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      )}

      {/* Origine: solo per le foto promosse dal feed della macchina */}
      {attachment.promoted_from && (
        <div className="px-2! py-1.5! border"
          style={{ background: 'var(--color-surface-1)', borderColor: 'var(--color-border)' }}>
          <p className="text-[8px] uppercase tracking-wider" style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>Origine</p>
          <p className="text-[11px] mt-px! truncate" style={{ color: 'var(--color-text)' }}>
            {(SOURCE_META[attachment.promoted_from.source] || SOURCE_META.scheda).label}
            {attachment.promoted_from.label ? ` · ${attachment.promoted_from.label}` : ''}
          </p>
          {attachment.promoted_by && (
            <p className="text-[9px] mt-px! truncate" style={{ fontFamily: F_MONO, color: 'var(--color-text-muted)' }}>
              In galleria da {attachment.promoted_by}
            </p>
          )}
        </div>
      )}

      {/* Uploader card compatta */}
      <div className="flex items-center gap-2 px-2! py-1.5! border"
        style={{ background: 'var(--color-surface-1)', borderColor: 'var(--color-border)' }}>
        <div className="w-6 h-6 grid place-items-center text-[9px] font-bold rounded-full shrink-0"
          style={{ fontFamily: F_MONO, background: 'var(--color-primary-light, #3db685)', color: '#061a0e' }}>
          {initials}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-medium truncate" style={{ color: 'var(--color-text)' }}>
            {attachment.uploaded_by_name || 'Origine sconosciuta'}
          </p>
          <p className="text-[9px] mt-px! truncate" style={{ fontFamily: F_MONO, color: 'var(--color-text-muted)' }}>
            {attachment.uploaded_at ? `${formatDate(attachment.uploaded_at)}` : 'Data non disponibile'}
          </p>
        </div>
      </div>

      {/* Actions row */}
      <div className="flex gap-1.5">
        <a href={attachment.url} target="_blank" rel="noopener"
          className="flex-1 flex items-center justify-center gap-1 py-1.5! text-[11px] font-bold uppercase tracking-wider text-white transition-colors"
          style={{ fontFamily: F_DISPLAY, background: 'var(--color-primary)', borderRadius: 2 }}
          onMouseEnter={(e) => e.currentTarget.style.background = 'var(--color-primary-light, #3db685)'}
          onMouseLeave={(e) => e.currentTarget.style.background = 'var(--color-primary)'}>
          <ExternalLink size={11} /> Apri
        </a>
        <a href={attachment.url} download={attachment.name}
          className="flex-1 flex items-center justify-center gap-1 py-1.5! text-[11px] font-bold uppercase tracking-wider transition-colors border"
          style={{ fontFamily: F_DISPLAY, color: 'var(--color-text)', borderColor: 'var(--color-border)', background: 'var(--color-surface-2)', borderRadius: 2 }}>
          <Download size={11} /> Scarica
        </a>
        <button onClick={() => onToggleFavorite(attachment)}
          className="px-2! py-1.5! transition-colors border"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface-2)', color: attachment.is_favorite ? GOLD : 'var(--color-text-faint)', borderRadius: 2 }}
          title={attachment.is_favorite ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}>
          <Star size={12} fill={attachment.is_favorite ? GOLD : 'none'} />
        </button>
        <button onClick={() => { if (confirm(`Togliere "${attachment.name}" dalla scheda?`)) { onRemove(attachment); onClose() } }}
          className="px-2! py-1.5! transition-colors border"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text-faint)', borderRadius: 2 }}
          onMouseEnter={(e) => e.currentTarget.style.color = 'var(--color-danger, #e03c31)'}
          onMouseLeave={(e) => e.currentTarget.style.color = 'var(--color-text-faint)'}
          title="Togli dalla scheda">
          <Trash2 size={12} />
        </button>
      </div>

      {/* AI extract */}
      {!isImage && (
        <div className="text-[11px] leading-snug p-2! mt-1!"
          style={{
            color: 'var(--color-text-muted)',
            background: 'rgba(139,111,245,0.07)',
            borderLeft: '2px solid #8b6ff5',
          }}>
          <span className="block text-[8px] uppercase tracking-widest mb-1!"
            style={{ fontFamily: F_MONO, color: '#8b6ff5' }}>⚡ Estratto AI</span>
          Apri il documento per leggerlo, oppure usa la chat AI per chiedere una sintesi.
        </div>
      )}
    </aside>
  )
}

// ──────────────────────────────────────────────────────────────
// MAIN
// ──────────────────────────────────────────────────────────────
export default function MachineDocumentationTab({
  sel, onUpload, onUploadFiles, onRemoveAttachment, onToggleFavorite, onSaveField, onOpenAssistant, reindexing = false,
  // v5.45: più file insieme, in fila; stato del caricamento; cartella e
  // nome di un file (cambiano solo quel file, migration 073).
  uploadProgress = null, onSetCategory, onRename,
  // Feed media della macchina (chat, segnalazioni, log, interventi):
  // arriva dal parent, che lo condivide col tree del left-rail.
  mediaItems = [], mediaLoading = false, onToggleMedia,
  // Stato controllato dal parent (left-rail tree). Se non passato, fallback
  // a state interno per riuso standalone.
  currentFolder: controlledFolder,
  onChangeFolder,
  typeFilter: controlledTypeFilter,
  onChangeTypeFilter,
  // Componenti della macchina: servono a dire da quale pezzo viene un file
  // e a riarchiviarlo su un altro, senza spostarlo di cartella.
  components = [],
  onSetAttachmentComponent,
}) {
  const attachments = useMemo(() => sel.attachments || [], [sel.attachments])

  const [innerFolder, setInnerFolder] = useState(null)
  const [innerTypeFilter, setInnerTypeFilter] = useState('all')
  const currentFolder = onChangeFolder ? (controlledFolder ?? null) : innerFolder
  const typeFilter = onChangeTypeFilter ? (controlledTypeFilter ?? 'all') : innerTypeFilter
  const setCurrentFolder = onChangeFolder || setInnerFolder
  const setTypeFilter = onChangeTypeFilter || setInnerTypeFilter
  const [searchQuery, setSearchQuery] = useState('')
  const [viewMode, setViewMode] = useState('list')
  const [dragOver, setDragOver] = useState(false)
  const dragCounter = useRef(0)
  // La selezione segue l'URL, non l'oggetto: dopo una stella o uno
  // spostamento l'elenco arriva nuovo dal server e la selezione resta.
  const [selectedUrl, setSelectedUrl] = useState(null)
  const selectedAttachment = useMemo(
    () => (selectedUrl ? attachments.find(a => a.url === selectedUrl) || null : null),
    [attachments, selectedUrl]
  )
  const setSelectedAttachment = (a) => setSelectedUrl(a?.url || null)
  // «Dove li metto?»: aperto dal tasto Carica della radice (files null) o
  // da un trascinamento sulla radice (files = quelli trascinati).
  const [chooser, setChooser] = useState(null)
  const [showAllRecent, setShowAllRecent] = useState(false)

  useEffect(() => { setSelectedUrl(null) }, [currentFolder, sel?.id])

  const filteredByChips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return attachments.filter(a => {
      if (typeFilter === 'pdf' && a.type !== 'pdf') return false
      if (typeFilter === 'image' && a.type !== 'image') return false
      if (typeFilter === 'favorites' && !a.is_favorite) return false
      if (q && !(a.name || '').toLowerCase().includes(q)) return false
      return true
    })
  }, [attachments, searchQuery, typeFilter])

  const itemsByCategory = useMemo(() => {
    const map = { [UNFILED]: [] }
    for (const cat of CATEGORIES) map[cat.id] = []
    for (const a of filteredByChips) map[folderOf(a)].push(a)
    return map
  }, [filteredByChips])
  const unfiledCount = useMemo(() => attachments.filter(a => folderOf(a) === UNFILED).length, [attachments])

  // Le foto del feed non ancora promosse: vivono nella cartella Galleria
  // Foto accanto agli attachments, ma restano dove sono nate finche'
  // qualcuno non le promuove con la stella.
  const fieldMedia = useMemo(() => {
    if (typeFilter === 'pdf' || typeFilter === 'favorites') return []
    const q = searchQuery.trim().toLowerCase()
    return mediaItems.filter(i => {
      if (i.is_featured) return false
      if (!q) return true
      return `${i.name || ''} ${i.source_label || ''} ${i.author_name || ''}`.toLowerCase().includes(q)
    })
  }, [mediaItems, typeFilter, searchQuery])

  // Visore: le foto della cartella nell'ordine in cui si vedono — prima la
  // galleria curata, poi quelle dal campo — così le frecce scorrono quello
  // che l'occhio ha appena visto. I video restano fuori: MediaLightbox
  // mostra immagini, un video si apre in una scheda.
  const [lightboxIndex, setLightboxIndex] = useState(null)

  const lightboxPhotos = useMemo(() => {
    const curated = (itemsByCategory.foto || []).filter(a => a.type !== 'video')
    const field = fieldMedia.filter(i => i.type !== 'video')
    return [...curated, ...field].map((item, i) => ({
      url: item.url,
      name: galleryFileName(item, sel?.name, i),
    }))
  }, [itemsByCategory.foto, fieldMedia, sel?.name])

  const openPhoto = (url) => {
    const idx = lightboxPhotos.findIndex(p => p.url === url)
    if (idx >= 0) setLightboxIndex(idx)
  }

  const totalFiles = attachments.length
  const indexedFiles = attachments.filter(a => a.type === 'pdf').length
  const favoriteFiles = attachments.filter(a => a.is_favorite).length

  const isFileDrag = (e) => Array.from(e.dataTransfer?.types || []).includes('Files')
  const handleDragEnter = (e) => { if (!isFileDrag(e)) return; e.preventDefault(); dragCounter.current++; setDragOver(true) }
  const handleDragLeave = (e) => { if (!isFileDrag(e)) return; e.preventDefault(); dragCounter.current--; if (dragCounter.current <= 0) setDragOver(false) }
  const handleDragOver = (e) => e.preventDefault()
  // In cattura: si spegne anche quando il file cade su una cartella, che
  // ferma la propagazione per caricare lì.
  const resetDrag = () => { dragCounter.current = 0; setDragOver(false) }
  const uploadInto = (files, folderId) => {
    if (!onUploadFiles || !files?.length) return
    onUploadFiles(files, folderId)
    setCurrentFolder(folderId)
  }
  const handleDrop = (e) => {
    e.preventDefault()
    const files = Array.from(e.dataTransfer.files || [])
    if (!files.length) return
    // Dentro una cartella: lì. Sulla radice: le sole foto vanno in
    // Galleria, tutto il resto chiede la cartella.
    if (currentFolder && currentFolder !== UNFILED) return uploadInto(files, currentFolder)
    if (files.every(f => f.type.startsWith('image/'))) return uploadInto(files, 'foto')
    setChooser({ files })
  }
  const chooseFolder = (folderId) => {
    const pending = chooser?.files
    setChooser(null)
    if (pending?.length) uploadInto(pending, folderId)
    else { onUpload(CATEGORY_BY_ID[folderId]?.uploadType, folderId); setCurrentFolder(folderId) }
  }

  const goToFolder = (id) => setCurrentFolder(id)
  const goToRoot = () => { setCurrentFolder(null); setTypeFilter('all') }

  const activeCategory = currentFolder ? CATEGORY_BY_ID[currentFolder] || null : null

  // Recenti (massimo 4 nei "Recenti & Preferiti", ordinati per uploaded_at desc)
  const recentForList = useMemo(() => {
    return [...filteredByChips]
      .sort((a, b) => {
        if (a.is_favorite && !b.is_favorite) return -1
        if (!a.is_favorite && b.is_favorite) return 1
        return (b.uploaded_at || '').localeCompare(a.uploaded_at || '')
      })
      .slice(0, showAllRecent ? undefined : 4)
  }, [filteredByChips, showAllRecent])

  return (
    <div
      className="relative animate-fade-in"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDropCapture={resetDrag}
      onDrop={handleDrop}
    >
      {/* Trascinamento: dentro una cartella copre tutto («Rilascia in…»);
          sulla radice lascia vedere le cartelle, che sono i bersagli. */}
      {dragOver && activeCategory && activeCategory.id !== UNFILED && (
        <div className="absolute z-50 border-2 border-dashed pointer-events-none flex flex-col items-center justify-center backdrop-blur-sm"
          style={{ inset: 8, gap: 8, borderRadius: 16, background: 'rgba(15,61,42,0.85)', borderColor: 'var(--color-primary-light, #3db685)' }}>
          <CategoryIcon3D category={activeCategory.id} size={72} fallback={<Upload3D size={72} />} />
          <p className="text-2xl font-semibold uppercase tracking-wider"
            style={{ fontFamily: F_DISPLAY, color: 'var(--color-primary-light, #3db685)' }}>Rilascia in {activeCategory.label}</p>
          <p className="text-[11px]" style={{ color: 'var(--color-text)' }}>Anche più file insieme · i PDF entrano nella biblioteca AI</p>
        </div>
      )}
      {dragOver && !activeCategory && (
        <div className="absolute z-50 pointer-events-none flex items-center rounded-full shadow-2xl"
          style={{ top: 8, left: '50%', transform: 'translateX(-50%)', gap: 8, padding: '6px 14px 6px 8px', background: 'var(--color-primary)', color: '#fff' }}>
          <Upload3D size={28} />
          <span className="text-[12px] font-semibold">Rilascia su una cartella, o qui per sceglierla</span>
        </div>
      )}

      {chooser && <FolderChooser files={chooser.files} onChoose={chooseFolder} onClose={() => setChooser(null)} />}

      {/* Layout: main + preview side (preview compare ≥lg) */}
      <div className="flex">
        <main className="flex-1 min-w-0 px-1! lg:pr-3.5! max-h-[78vh] overflow-y-auto">
          <AiBar machineId={sel?.id} reindexing={reindexing} totalFiles={totalFiles} indexedFiles={indexedFiles} onOpenAssistant={onOpenAssistant} />

          {/* Toolbar compatta */}
          <div className="flex items-center gap-2 mb-2.5! flex-wrap">
            <div className="flex items-center gap-1 text-[13px] uppercase tracking-wide font-semibold"
              style={{ fontFamily: F_DISPLAY }}>
              <button onClick={goToRoot}
                className="flex items-center gap-1 px-1.5! py-1! transition-colors"
                style={{ color: !currentFolder ? GOLD : 'var(--color-text-muted)' }}>
                <Folder size={12} fill="currentColor" /> Documentazione
              </button>
              {currentFolder && (
                <>
                  <span style={{ color: 'var(--color-text-faint)' }}>›</span>
                  <span style={{ color: GOLD }}>{activeCategory?.label}</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 px-2.5! py-1.5! border min-w-[160px] max-w-[240px] flex-1"
              style={{ background: 'var(--color-surface-1)', borderColor: 'var(--color-border)', borderRadius: 2 }}>
              <Search size={11} style={{ color: 'var(--color-text-muted)' }} />
              <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                placeholder="Cerca documento…"
                className="bg-transparent border-none outline-none text-[12px] flex-1 min-w-0"
                style={{ color: 'var(--color-text)' }} />
              {searchQuery && (
                <button onClick={() => setSearchQuery('')} style={{ color: 'var(--color-text-faint)' }}>
                  <X size={10} />
                </button>
              )}
            </div>

            {/* Filter chips */}
            {[
              { id: 'all', label: 'Tutti', count: attachments.length },
              { id: 'pdf', label: 'PDF', count: attachments.filter(a => a.type === 'pdf').length },
              { id: 'image', label: 'Foto', count: attachments.filter(a => a.type === 'image').length },
              { id: 'favorites', label: '★', count: favoriteFiles },
            ].map(f => {
              const active = typeFilter === f.id
              return (
                <button key={f.id} onClick={() => setTypeFilter(f.id)}
                  className="px-2! py-1.5! text-[10px] uppercase tracking-wider border flex items-center gap-1 transition-colors"
                  style={{
                    fontFamily: F_MONO,
                    background: active ? 'rgba(42,157,110,0.15)' : 'var(--color-surface-1)',
                    color: active ? 'var(--color-primary-light, #3db685)' : 'var(--color-text-muted)',
                    borderColor: active ? 'var(--color-primary)' : 'var(--color-border)',
                    borderRadius: 2,
                  }}>
                  {f.label}
                  <span className="text-[9px] px-0.5!"
                    style={{
                      background: active ? 'var(--color-primary)' : 'var(--color-surface-3)',
                      color: active ? '#fff' : 'var(--color-text-muted)',
                    }}>{f.count}</span>
                </button>
              )
            })}

            {activeCategory && activeCategory.id !== 'foto' && (
              <div className="flex border" style={{ background: 'var(--color-surface-1)', borderColor: 'var(--color-border)', borderRadius: 2 }}>
                {[
                  { id: 'grid', icon: <LayoutGrid size={12} /> },
                  { id: 'list', icon: <List size={12} /> },
                ].map(v => (
                  <button key={v.id} onClick={() => setViewMode(v.id)}
                    className="px-2! py-1.5! transition-colors"
                    style={{
                      background: viewMode === v.id ? 'var(--color-surface-3)' : 'transparent',
                      color: viewMode === v.id ? 'var(--color-text)' : 'var(--color-text-muted)',
                    }} title={v.id === 'grid' ? 'Griglia' : 'Elenco'}>
                    {v.icon}
                  </button>
                ))}
              </div>
            )}

            <button onClick={() => (activeCategory && activeCategory.uploadType ? onUpload(activeCategory.uploadType, activeCategory.id) : setChooser({ files: null }))}
              className="flex items-center gap-1.5 px-3! py-1.5! text-[11px] font-semibold uppercase tracking-wider text-white transition-colors"
              style={{
                fontFamily: F_DISPLAY, background: 'var(--color-primary)',
                boxShadow: '0 0 16px rgba(42,157,110,0.30)', borderRadius: 2,
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = 'var(--color-primary-light, #3db685)'}
              onMouseLeave={(e) => e.currentTarget.style.background = 'var(--color-primary)'}>
              <Plus size={11} strokeWidth={2.5} /> Carica
            </button>
          </div>

          {/* Caricamento in corso: un file alla volta */}
          {uploadProgress && (
            <div className="border" style={{ marginBottom: 10, padding: '8px 10px', borderRadius: 10, background: 'rgba(42,157,110,0.08)', borderColor: 'rgba(42,157,110,0.35)' }}>
              <div className="flex items-center text-[11px]" style={{ gap: 8, color: 'var(--color-text)' }}>
                <Loader2 size={13} className="animate-spin shrink-0" style={{ color: 'var(--color-primary-light, #3db685)' }} />
                <span className="shrink-0 font-semibold">Carico {uploadProgress.done + 1} di {uploadProgress.total}</span>
                <span className="truncate" style={{ color: 'var(--color-text-muted)' }}>{uploadProgress.name}</span>
              </div>
              <div className="w-full overflow-hidden" style={{ marginTop: 6, height: 4, borderRadius: 4, background: 'var(--color-surface-3)' }}>
                <div style={{ height: '100%', width: `${Math.round(((uploadProgress.done + 0.5) / uploadProgress.total) * 100)}%`, background: 'var(--color-primary)', transition: 'width .3s ease' }} />
              </div>
            </div>
          )}

          {/* File senza cartella: si vedono e si spostano */}
          {!currentFolder && unfiledCount > 0 && (
            <button onClick={() => goToFolder(UNFILED)}
              className="w-full flex items-center text-left border"
              style={{ marginBottom: 10, padding: '8px 10px', gap: 8, borderRadius: 10, background: 'rgba(245,158,11,0.08)', borderColor: 'rgba(245,158,11,0.45)', color: '#f59e0b' }}>
              <AlertTriangle size={14} className="shrink-0" />
              <span className="text-[12px] flex-1">
                {unfiledCount === 1 ? '1 file senza cartella' : `${unfiledCount} file senza cartella`}: aprili e scegli dove vanno.
              </span>
              <span className="text-[11px] font-semibold">Apri →</span>
            </button>
          )}

          {/* Folder grid 3-col compatta o vista cartella */}
          {!currentFolder ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2" style={{ marginBottom: 12 }}>
                {CATEGORIES.map(cat => (
                  <FolderCard key={cat.id}
                    category={cat}
                    items={itemsByCategory[cat.id] || []}
                    extraCount={cat.id === 'foto' ? fieldMedia.length : 0}
                    onClick={() => goToFolder(cat.id)}
                    onDropFiles={uploadInto}
                  />
                ))}
              </div>

              {/* Recenti & Preferiti — riga 2-col compatta */}
              <div className="flex items-center gap-2 mt-1! mb-1.5!">
                <span className="text-[9px] uppercase tracking-[0.18em]"
                  style={{ fontFamily: F_MONO, color: 'var(--color-text-muted)' }}>★ Recenti & preferiti</span>
                <span className="flex-1 h-px" style={{ background: 'var(--color-border)' }} />
                {filteredByChips.length > 4 && (
                  <button onClick={() => setShowAllRecent(v => !v)} className="text-[9px] uppercase tracking-wider"
                    style={{ fontFamily: F_MONO, color: 'var(--color-primary-light, #3db685)' }}>
                    {showAllRecent ? 'Solo i recenti ↑' : `Vedi tutti (${filteredByChips.length}) →`}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                {recentForList.length === 0 && (
                  <button onClick={() => setChooser({ files: null })}
                    className="md:col-span-2 flex items-center border border-dashed text-left"
                    style={{ gap: 12, padding: '10px 12px', borderRadius: 12, background: 'var(--color-surface-1)', borderColor: 'var(--color-border)' }}>
                    <Upload3D size={44} />
                    <div className="flex-1 min-w-0">
                      <p className="text-[12px] font-semibold" style={{ color: 'var(--color-text)' }}>Nessun file su questa macchina</p>
                      <p className="text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
                        Trascina qui manuali, schemi e foto (anche più file insieme), o clicca per scegliere la cartella.
                      </p>
                    </div>
                  </button>
                )}
                {recentForList.map((a, i) => {
                  const cat = CATEGORY_BY_ID[folderOf(a)]
                  return (
                    <button key={`${a.url}-${i}`}
                      onClick={() => { goToFolder(folderOf(a)); setSelectedAttachment(a) }}
                      className="flex items-center gap-2 px-2! py-1.5! border transition-all text-left"
                      style={{ background: 'var(--color-surface-1)', borderColor: 'var(--color-border)', borderRadius: 2 }}
                      onMouseEnter={(e) => e.currentTarget.style.background = 'var(--color-surface-2)'}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'var(--color-surface-1)'}>
                      <div className="w-6 h-[30px] grid place-items-center text-[8px] font-bold text-white relative shrink-0"
                        style={{ background: a.type === 'image' ? '#5b8eff' : '#e03c31', fontFamily: F_MONO }}>
                        {a.type === 'image' ? 'IMG' : 'PDF'}
                        <span className="absolute top-0 right-0 w-1.5 h-1.5"
                          style={{ background: 'rgba(255,255,255,0.3)', clipPath: 'polygon(0 0, 100% 0, 100% 100%)' }} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px] font-medium truncate" style={{ color: 'var(--color-text)' }}>{a.name}</p>
                        <p className="text-[9px] mt-px! truncate"
                          style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>
                          {a.uploaded_by_name || cat.label}
                          {a.uploaded_at && ` · ${timeAgo(a.uploaded_at)}`}
                          {` · ${cat.label}`}
                        </p>
                      </div>
                      <Star size={11} fill={a.is_favorite ? GOLD : 'none'}
                        stroke={a.is_favorite ? GOLD : 'var(--color-text-faint)'}
                        className="shrink-0" />
                    </button>
                  )
                })}
              </div>
            </>
          ) : (
            <FolderView
              category={activeCategory || UNFILED_CATEGORY}
              items={itemsByCategory[(activeCategory || UNFILED_CATEGORY).id] || []}
              onUpload={onUpload}
              onRemove={onRemoveAttachment}
              onToggleFavorite={onToggleFavorite}
              sel={sel}
              onSaveField={onSaveField}
              onSelect={setSelectedAttachment}
              selectedAttachment={selectedAttachment}
              viewMode={viewMode}
              fieldMedia={fieldMedia}
              fieldMediaLoading={mediaLoading}
              onToggleMedia={onToggleMedia}
              onOpenPhoto={openPhoto}
            />
          )}
        </main>

        <PreviewPanel
          attachment={selectedAttachment}
          onRemove={onRemoveAttachment}
          onToggleFavorite={onToggleFavorite}
          onClose={() => setSelectedAttachment(null)}
          components={components}
          onSetComponent={onSetAttachmentComponent}
          onSetCategory={onSetCategory}
          onRename={onRename}
        />
      </div>

      {/* Anteprima inline su < lg (mobile/tablet stretto) */}
      {selectedAttachment && (
        <div className="lg:hidden mt-2.5!">
          <div className="p-2.5! border" style={{ background: 'var(--color-surface-2)', borderColor: 'var(--color-border)', borderRadius: 2 }}>
            <div className="flex items-center gap-2.5">
              {selectedAttachment.type === 'image' ? (
                <img src={selectedAttachment.url} alt="" className="w-12 h-12 object-cover" />
              ) : (
                <div className="w-10 h-12 grid place-items-center text-[9px] font-bold text-white"
                  style={{ background: '#e03c31', fontFamily: F_MONO }}>PDF</div>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-[12px] font-medium truncate" style={{ color: 'var(--color-text)' }}>{selectedAttachment.name}</p>
                <p className="text-[9px]" style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>
                  {selectedAttachment.uploaded_by_name || '—'}
                  {selectedAttachment.uploaded_at && ` · ${timeAgo(selectedAttachment.uploaded_at)}`}
                </p>
              </div>
              <a href={selectedAttachment.url} target="_blank" rel="noopener"
                className="px-2.5! py-1.5! text-[11px] font-bold uppercase text-white"
                style={{ background: 'var(--color-primary)', fontFamily: F_DISPLAY, borderRadius: 2 }}>
                Apri
              </a>
              <button onClick={() => setSelectedAttachment(null)} className="p-1.5!" style={{ color: 'var(--color-text-faint)' }}>
                <X size={12} />
              </button>
            </div>
          </div>
        </div>
      )}

      {lightboxIndex !== null && lightboxPhotos.length > 0 && (
        <MediaLightbox
          images={lightboxPhotos}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}

      {/* Status bar minimale */}
      <div className="flex items-center gap-3 mt-2.5! px-3! py-1.5! border-t"
        style={{ borderColor: 'var(--color-border)', fontFamily: F_MONO }}>
        <span className="w-1.5 h-1.5 rounded-full"
          style={{ background: 'var(--color-primary-light, #3db685)', boxShadow: '0 0 6px var(--color-primary-glow)' }} />
        <span className="text-[9px] uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
          {reindexing ? 'Indicizzazione…' : 'Connesso · biblioteca AI online'}
        </span>
        <span className="hidden md:inline text-[9px] uppercase tracking-wider"
          style={{ color: 'var(--color-text-muted)' }}>
          · {CATEGORIES.length} cartelle · {totalFiles} file
        </span>
        {favoriteFiles > 0 && (
          <span className="hidden md:inline text-[9px] uppercase tracking-wider" style={{ color: GOLD }}>
            · ★ {favoriteFiles}
          </span>
        )}
        {fieldMedia.length > 0 && (
          <span className="hidden md:inline text-[9px] uppercase tracking-wider" style={{ color: '#00d4ff' }}>
            · {fieldMedia.length} dal campo
          </span>
        )}
        <div className="ml-auto! hidden md:flex text-[9px] uppercase tracking-wider"
          style={{ color: 'var(--color-text-faint)' }}>
          ↓ Trascina file qui per caricarli
        </div>
      </div>
    </div>
  )
}
