/**
 * MachineComponentsTab — I pezzi della macchina, dal campo
 *
 * Lato admin il tab Componenti è una scrivania: elenco a sinistra, scheda
 * a destra. Qui no. Davanti alla macchina il pezzo serve per fare tre
 * cose — guardare com'era, dire che si è rotto, dire cosa si è fatto — e
 * ognuna deve stare a un tap dal nome del pezzo.
 *
 * Elenco → scheda del pezzo. La scheda sostituisce l'elenco dentro il tab
 * invece di aprire una schermata nuova, così l'intestazione della
 * macchina resta visibile: chi guarda sa sempre di quale impianto è
 * quella pompa.
 *
 * v5.38 — pezzi dentro i pezzi (migration 071): l'elenco è un albero a
 * due livelli, Riempitrice → Valvola di riempimento. Per il tecnico sono
 * tutti "pezzi", alcuni con altri pezzi dentro: niente "gruppi". Tecnici
 * e admin aggiungono e correggono pezzi da qui e creano i piani del
 * pezzo; l'admin li rivede dopo, dalla console (qui non si vede).
 *
 * Nella scheda del pezzo prima le quattro azioni (a griglia), poi quello
 * che si viene a cercare: i pezzi dentro, i documenti, le foto. Storia,
 * piani e scheda tecnica dopo.
 *
 * I file caricati da qui NON escono dalla macchina (ADR-012): finiscono
 * in `machines.attachments` con l'etichetta del pezzo, quindi restano
 * nella galleria e nelle cartelle del macchinario.
 *
 * Misure guanti: righe elenco da 88px, azioni da 68px, testo lista 18px,
 * nessun bersaglio sotto 56px.
 */

import { useMemo, useState } from 'react'
import {
  Package, ChevronRight, ArrowLeft, Camera, FilePlus, Wrench,
  AlertTriangle, FileText, ExternalLink, Image as ImageIcon, Clock,
  Layers, Plus, Pencil, CalendarClock,
} from 'lucide-react'
import { timeAgo, formatDate, isReportOpen, isTerminalStatus } from '../../lib/constants'
import { getClosure } from '../../lib/closure'
import { categoryLabel } from '../../lib/machineDocCategories'
import { galleryFileName } from '../../lib/mediaFile'
import { TabHeading, TabActionRow, TabEmptyFrame, CategorySheet, ActionGrid } from './MachineTabParts'
import { padX, padRow } from './machineTabs'
import { EmptyState } from '../ui'
import MediaLightbox from '../media/MediaLightbox'
import { useHaptic } from '../../hooks/useHaptic'

const CYAN = '#22d3ee'

// ──────────────────────────────────────────────────────────────
// Elenco: una riga per pezzo
// ──────────────────────────────────────────────────────────────
function ComponentRow({ component, files, openReports, childCount = 0, nested = false, onOpen }) {
  const subtitle = [component.type, component.manufacturer, component.model]
    .filter(Boolean).join(' · ')
  const Icon = childCount > 0 ? Layers : Package

  return (
    <button
      onClick={onOpen}
      className="relative w-full flex items-center gap-[3.5vw] border-t text-left active:bg-surface-2 transition-colors"
      style={{
        paddingLeft: nested ? '10vw' : '4vw', paddingRight: '4vw',
        minHeight: nested ? 80 : 88, borderColor: 'var(--color-border-subtle)',
      }}
    >
      {/* Il filo a sinistra lega i pezzi a quello che li contiene */}
      {nested && (
        <span aria-hidden="true" className="absolute"
          style={{ left: '6vw', top: 0, bottom: 0, width: 2, background: CYAN + '55' }} />
      )}
      <span
        className={`${nested ? 'w-10 h-10' : 'w-12 h-12'} rounded-2xl flex items-center justify-center shrink-0`}
        style={{ background: CYAN + (nested ? '14' : '22') }}
      >
        <Icon size={nested ? 20 : 24} style={{ color: CYAN }} />
      </span>

      <span className="flex-1 min-w-0" style={padRow}>
        <span className={`block ${nested ? 'text-[17px]' : 'text-[18px]'} font-medium text-themed break-words`}>{component.name}</span>
        {subtitle && (
          <span className="block font-mono text-[11px] uppercase tracking-wider text-faint truncate" style={{ marginTop: 4 }}>
            {subtitle}
          </span>
        )}
        <span className="flex items-center gap-[3vw] flex-wrap" style={{ marginTop: 6 }}>
          {childCount > 0 && (
            <span className="flex items-center gap-1 font-mono text-[11px]" style={{ color: CYAN }}>
              <Package size={12} /> {childCount} pezz{childCount === 1 ? 'o' : 'i'} dentro
            </span>
          )}
          {openReports > 0 && (
            <span className="flex items-center gap-1 font-mono text-[11px]" style={{ color: '#ffaa2c' }}>
              <AlertTriangle size={12} /> {openReports} aperte
            </span>
          )}
          <span className="flex items-center gap-1 font-mono text-[11px]"
            style={{ color: files > 0 ? CYAN : 'var(--color-text-faint)' }}>
            <FileText size={12} /> {files} file
          </span>
        </span>
      </span>

      <ChevronRight size={22} className="shrink-0 text-faint" />
    </button>
  )
}

// ──────────────────────────────────────────────────────────────
// Scheda del pezzo
// ──────────────────────────────────────────────────────────────
function ComponentDetail({
  component, machine, files, reports, logs, canLogWork, uploading,
  parent, pieces = [], plans = [], canEdit = false, childInfo,
  onBack, onOpenChild, onCapture, onUploadDoc, onRegisterWork, onReport, onViewReport,
  onEdit, onAddChild, onNewPlan,
}) {
  const haptic = useHaptic()
  const [picking, setPicking] = useState(false)
  const [lightbox, setLightbox] = useState(null)

  const photos = useMemo(() => files.filter(f => f.type === 'image'), [files])
  const documents = useMemo(() => files.filter(f => f.type !== 'image'), [files])

  const specs = [
    ['Costruttore', component.manufacturer],
    ['Modello', component.model],
    ['Matricola', component.serial_number],
    ['Anno', component.year],
    ['Dati di targa', component.nameplate?.text],
  ].filter(([, value]) => value)

  return (
    <div>
      {/* Torna su di un livello — riga piena, non una freccia da centrare
          col dito. Da un pezzo dentro un altro si torna a quello. */}
      <button
        onClick={() => { haptic.light(); onBack() }}
        className="w-full flex items-center gap-[3vw] border-b active:bg-surface-2 transition-colors"
        style={{ ...padX, minHeight: 60, borderColor: 'var(--color-border-subtle)' }}
      >
        <ArrowLeft size={20} className="text-muted shrink-0" />
        <span className="font-mono text-[12px] uppercase tracking-wider text-muted truncate">
          {parent ? parent.name : 'Tutti i pezzi'}
        </span>
      </button>

      {/* Intestazione del pezzo */}
      <div className="flex items-center gap-[3.5vw]" style={{ ...padX, paddingTop: '4vw', paddingBottom: '3vw' }}>
        <span className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0" style={{ background: CYAN + '22' }}>
          {pieces.length > 0
            ? <Layers size={28} style={{ color: CYAN }} />
            : <Package size={28} style={{ color: CYAN }} />}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[22px] font-bold text-themed break-words leading-tight">{component.name}</span>
          {(parent || component.type) && (
            <span className="block font-mono text-[11px] uppercase tracking-wider truncate" style={{ marginTop: 4, color: CYAN }}>
              {[parent ? `dentro ${parent.name}` : null, component.type].filter(Boolean).join(' · ')}
            </span>
          )}
        </span>
        {canEdit && (
          <button
            onClick={() => { haptic.light(); onEdit?.(component) }}
            aria-label={`Modifica ${component.name}`}
            className="w-[56px] h-[56px] rounded-2xl flex items-center justify-center bg-surface-2 active:bg-surface-3 shrink-0"
          >
            <Pencil size={22} className="text-muted" />
          </button>
        )}
      </div>

      {/* Le azioni per cui si apre la scheda di un pezzo */}
      <ActionGrid actions={[
        { icon: Camera, label: uploading ? 'Carico…' : 'Scatta foto', tone: '#a78bfa', disabled: uploading,
          onClick: () => onCapture(component) },
        { icon: FilePlus, label: 'Carica file', tone: CYAN,
          onClick: () => { haptic.light(); setPicking(true) } },
        ...(canLogWork ? [{ icon: Wrench, label: 'Registra intervento', tone: '#3ddc84',
          onClick: () => { haptic.light(); onRegisterWork(component) } }] : []),
        { icon: AlertTriangle, label: 'Segnala guasto', tone: '#ffaa2c',
          onClick: () => { haptic.medium(); onReport(component) } },
      ]} />

      {/* Pezzi dentro: solo al primo livello (071, due livelli) */}
      {!parent && pieces.length > 0 && (
        <>
          <TabHeading>{pieces.length} pezz{pieces.length === 1 ? 'o' : 'i'} dentro</TabHeading>
          {pieces.map(c => (
            <ComponentRow
              key={c.id}
              component={c}
              files={childInfo?.(c.id).files || 0}
              openReports={childInfo?.(c.id).openReports || 0}
              nested
              onOpen={() => { haptic.light(); onOpenChild(c.id) }}
            />
          ))}
          {canEdit && (
            <TabActionRow
              icon={Plus}
              label="Aggiungi pezzo dentro"
              onClick={() => { haptic.light(); onAddChild?.(component) }}
            />
          )}
        </>
      )}

      {/* Documenti del pezzo */}
      {documents.length > 0 && (
        <>
          <TabHeading>{documents.length} documenti</TabHeading>
          {documents.map((f, i) => (
            <div key={f.url || i} className="flex items-center gap-[3.5vw] border-t"
              style={{ paddingLeft: '4vw', paddingRight: '2vw', minHeight: 88, borderColor: 'var(--color-border-subtle)' }}>
              <span className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0" style={{ background: '#ef444422' }}>
                <FileText size={24} style={{ color: '#ef4444' }} />
              </span>
              <a href={f.url} target="_blank" rel="noopener" className="flex-1 min-w-0" style={padRow}>
                <span className="block text-[18px] font-medium text-themed break-words">{f.name}</span>
                <span className="block font-mono text-[11px] uppercase tracking-wider text-faint truncate" style={{ marginTop: 6 }}>
                  {categoryLabel(f.category)}{f.uploaded_at ? ` · ${timeAgo(f.uploaded_at)}` : ''}
                </span>
              </a>
              <a href={f.url} target="_blank" rel="noopener" aria-label={`Apri ${f.name}`}
                className="w-[56px] h-[56px] rounded-2xl flex items-center justify-center shrink-0 active:bg-surface-3"
                style={{ border: '1px solid var(--color-border)' }}>
                <ExternalLink size={22} style={{ color: 'var(--color-primary)' }} />
              </a>
            </div>
          ))}
        </>
      )}

      {/* Foto del pezzo */}
      {photos.length > 0 && (
        <>
          <TabHeading>{photos.length} foto</TabHeading>
          <div className="grid grid-cols-3 gap-[2vw]" style={{ ...padX, paddingBottom: '4vw' }}>
            {photos.map((f, i) => (
              <button
                key={f.url || i}
                onClick={() => { haptic.light(); setLightbox(i) }}
                aria-label={`Apri ${f.name || 'foto'}`}
                className="aspect-square rounded-xl overflow-hidden press-scale"
                style={{ background: 'var(--color-surface-2)' }}
              >
                <img src={f.thumb_url || f.url} alt="" loading="lazy" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </>
      )}

      {files.length === 0 && (
        <TabEmptyFrame>
          <EmptyState
            icon={<ImageIcon size={44} style={{ margin: '0 auto' }} className="text-faint" />}
            title="Nessun file su questo pezzo"
            subtitle="Scatta la targhetta o carica il manuale: restano anche nella galleria e nelle cartelle del macchinario."
          />
        </TabEmptyFrame>
      )}

      {/* Segnalazioni sul pezzo */}
      {reports.length > 0 && (
        <>
          <TabHeading>{reports.length} segnalazioni su questo pezzo</TabHeading>
          {reports.map(r => {
            const closure = isTerminalStatus(r.status) ? getClosure(r) : null
            const resolution = closure ? [closure.rootCause, closure.action].filter(Boolean).join(' → ') : ''
            return (
              <button key={r.id} onClick={() => { haptic.light(); onViewReport?.(r) }}
                className="w-full flex items-center gap-[3.5vw] border-t text-left active:bg-surface-2 transition-colors"
                style={{ ...padX, minHeight: 76, borderColor: 'var(--color-border-subtle)' }}>
                <AlertTriangle size={20} className="shrink-0"
                  style={{ color: isReportOpen(r) ? '#ffaa2c' : 'var(--color-text-faint)' }} />
                <span className="flex-1 min-w-0" style={padRow}>
                  <span className="block text-[17px] text-themed break-words">{r.title}</span>
                  {/* Sulle concluse: com'è stato risolto, la cosa che si viene a cercare qui */}
                  {resolution && (
                    <span className="block text-[13px] text-secondary" style={{
                      marginTop: 4, lineHeight: 1.35,
                      display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                    }}>
                      {resolution}
                    </span>
                  )}
                  <span className="block font-mono text-[11px] uppercase tracking-wider text-faint" style={{ marginTop: 4 }}>
                    {r.status}{r.created_at ? ` · ${timeAgo(r.created_at)}` : ''}
                  </span>
                </span>
                <ChevronRight size={20} className="shrink-0 text-faint" />
              </button>
            )
          })}
        </>
      )}

      {/* Storico interventi sul pezzo */}
      {logs.length > 0 && (
        <>
          <TabHeading>{logs.length} interventi registrati</TabHeading>
          {logs.map(l => (
            <div key={l.id} className="flex items-start gap-[3.5vw] border-t"
              style={{ ...padX, ...padRow, borderColor: 'var(--color-border-subtle)' }}>
              <Clock size={20} className="shrink-0 text-faint" style={{ marginTop: 2 }} />
              <span className="flex-1 min-w-0">
                <span className="block text-[17px] text-themed break-words">{l.title}</span>
                <span className="block font-mono text-[11px] uppercase tracking-wider text-faint" style={{ marginTop: 4 }}>
                  {l.performed_at ? formatDate(l.performed_at) : '—'}
                  {l.performed_by_name ? ` · ${l.performed_by_name}` : ''}
                </span>
                {l.description && (
                  <span className="block text-[15px] text-secondary leading-relaxed" style={{ marginTop: 6 }}>
                    {l.description}
                  </span>
                )}
              </span>
            </div>
          ))}
        </>
      )}

      {/* Piani di manutenzione del pezzo */}
      {(plans.length > 0 || canEdit) && (
        <>
          <TabHeading>
            {plans.length > 0 ? `${plans.length} pian${plans.length === 1 ? 'o' : 'i'} di manutenzione` : 'Piani di manutenzione'}
          </TabHeading>
          {plans.map(pl => (
            <div key={pl.id} className="flex items-center gap-[3.5vw] border-t"
              style={{ ...padX, minHeight: 72, borderColor: 'var(--color-border-subtle)' }}>
              <CalendarClock size={20} className="shrink-0" style={{ color: '#3ddc84' }} />
              <span className="flex-1 min-w-0" style={padRow}>
                <span className="block text-[17px] text-themed break-words">{pl.name}</span>
                <span className="block font-mono text-[11px] uppercase tracking-wider text-faint truncate" style={{ marginTop: 4 }}>
                  Ogni {pl.frequency_days}g · {pl.assigned_to_name || 'Da assegnare'}
                </span>
              </span>
            </div>
          ))}
          {canEdit && (
            <TabActionRow
              icon={Plus}
              label="Nuovo piano"
              tone="#3ddc84"
              onClick={() => { haptic.light(); onNewPlan?.(component) }}
            />
          )}
        </>
      )}

      {/* Scheda tecnica, con la foto della targhetta */}
      {(specs.length > 0 || component.nameplate?.photo_url) && (
        <>
          <TabHeading>Scheda tecnica</TabHeading>
          <div className="border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
            {component.nameplate?.photo_url && (
              <div className="flex items-center gap-[4vw] border-b"
                style={{ ...padX, ...padRow, borderColor: 'var(--color-border-subtle)' }}>
                <span className="font-mono text-[11px] uppercase tracking-wider text-faint" style={{ minWidth: '32vw' }}>
                  Targhetta
                </span>
                <a href={component.nameplate.photo_url} target="_blank" rel="noopener"
                  aria-label={`Foto della targhetta di ${component.name}`}
                  className="block rounded-xl overflow-hidden press-scale"
                  style={{ width: 120, height: 90, background: 'var(--color-surface-2)' }}>
                  <img src={component.nameplate.photo_url} alt="" loading="lazy" className="w-full h-full object-cover" />
                </a>
              </div>
            )}
            {specs.map(([label, value]) => (
              <div key={label} className="flex items-center gap-[4vw] border-b"
                style={{ ...padX, ...padRow, borderColor: 'var(--color-border-subtle)' }}>
                <span className="font-mono text-[11px] uppercase tracking-wider text-faint" style={{ minWidth: '32vw' }}>
                  {label}
                </span>
                <span className="flex-1 text-[17px] text-themed break-words">{value}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {component.notes && (
        <>
          <TabHeading>Note</TabHeading>
          <p className="text-[16px] text-secondary leading-relaxed" style={{ ...padX, paddingBottom: '4vw' }}>
            {component.notes}
          </p>
        </>
      )}

      {/* Un pezzo senza pezzi dentro può riceverne: in fondo, non in mezzo */}
      {!parent && pieces.length === 0 && canEdit && (
        <div style={{ marginTop: '6vw' }}>
          <TabActionRow
            icon={Plus}
            label="Aggiungi pezzo dentro"
            onClick={() => { haptic.light(); onAddChild?.(component) }}
          />
        </div>
      )}

      <div style={{ height: '8vw' }} />

      {picking && (
        <CategorySheet
          onPick={(category) => { setPicking(false); onUploadDoc(category, component) }}
          onClose={() => setPicking(false)}
        />
      )}

      {lightbox !== null && photos.length > 0 && (
        <MediaLightbox
          images={photos.map((f, i) => ({
            url: f.url,
            // Il nome del file scaricato dice macchina, pezzo e data: in una
            // cartella Download `1712345678-IMG_0042.jpg` non si ritrova.
            name: galleryFileName({ ...f, source_label: f.component_name }, machine?.name, i),
          }))}
          initialIndex={lightbox}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  )
}

// ──────────────────────────────────────────────────────────────
export default function MachineComponentsTab({
  machine, components = [], attachments, reports = [], logs = [], plans = [],
  canLogWork = false, canEdit = false, uploading = false,
  onCapture, onUploadDoc, onRegisterWork, onReport, onViewReport,
  onAddComponent, onEditComponent, onNewPlan,
  // Il pezzo aperto lo tiene la scheda: quando c'è, la barra Carica /
  // Registra in fondo si toglie e restano le azioni del pezzo.
  openId = null, onOpenIdChange,
}) {
  const haptic = useHaptic()
  const setOpenId = (id) => onOpenIdChange?.(id)

  const files = useMemo(() => attachments || machine?.attachments || [], [attachments, machine?.attachments])

  const filesByComponent = useMemo(() => {
    const map = {}
    for (const f of files) {
      if (!f.component_id) continue
      ;(map[f.component_id] = map[f.component_id] || []).push(f)
    }
    return map
  }, [files])

  const reportsByComponent = useMemo(() => {
    const map = {}
    for (const r of reports) {
      if (!r.component_id) continue
      ;(map[r.component_id] = map[r.component_id] || []).push(r)
    }
    return map
  }, [reports])

  const logsByComponent = useMemo(() => {
    const map = {}
    for (const l of logs) {
      if (!l.component_id) continue
      ;(map[l.component_id] = map[l.component_id] || []).push(l)
    }
    return map
  }, [logs])

  // Albero a due livelli. Un pezzo dentro un pezzo che non c'è (non
  // dovrebbe succedere: ON DELETE SET NULL) sale al primo livello.
  const { top, childrenOf } = useMemo(() => {
    const ids = new Set(components.map(c => c.id))
    const kids = {}
    const roots = []
    for (const c of components) {
      if (c.parent_id && ids.has(c.parent_id)) (kids[c.parent_id] = kids[c.parent_id] || []).push(c)
      else roots.push(c)
    }
    return { top: roots, childrenOf: kids }
  }, [components])

  const infoOf = (id) => ({
    files: (filesByComponent[id] || []).length,
    openReports: (reportsByComponent[id] || []).filter(isReportOpen).length,
  })

  if (components.length === 0) {
    return (
      <div>
        <TabEmptyFrame>
          <EmptyState
            icon={<Package size={44} style={{ margin: '0 auto' }} className="text-faint" />}
            title="Nessun pezzo registrato"
            subtitle={canEdit
              ? 'Sciacquatrice, riempitrice, tappatore: aggiungi i pezzi che vedi. Dentro ognuno puoi aggiungerne altri, come le valvole della riempitrice.'
              : "Pompe, motori, quadri: quando vengono registrati, qui trovi la loro scheda, i loro documenti e le loro segnalazioni."}
          />
        </TabEmptyFrame>
        {canEdit && (
          <div style={{ marginTop: '6vw' }}>
            <TabActionRow icon={Plus} label="Aggiungi pezzo"
              onClick={() => { haptic.light(); onAddComponent?.(null) }} />
          </div>
        )}
      </div>
    )
  }

  const open = components.find(c => c.id === openId)

  if (open) {
    const parent = open.parent_id ? components.find(c => c.id === open.parent_id) : null
    return (
      <ComponentDetail
        key={open.id}
        component={open}
        machine={machine}
        parent={parent}
        pieces={childrenOf[open.id] || []}
        plans={plans.filter(p => p.component_id === open.id)}
        files={filesByComponent[open.id] || []}
        reports={reportsByComponent[open.id] || []}
        logs={logsByComponent[open.id] || []}
        canLogWork={canLogWork}
        canEdit={canEdit}
        uploading={uploading}
        childInfo={infoOf}
        onBack={() => setOpenId(parent ? parent.id : null)}
        onOpenChild={setOpenId}
        onCapture={onCapture}
        onUploadDoc={onUploadDoc}
        onRegisterWork={onRegisterWork}
        onReport={onReport}
        onViewReport={onViewReport}
        onEdit={onEditComponent}
        onAddChild={(c) => onAddComponent?.(c.id)}
        onNewPlan={onNewPlan}
      />
    )
  }

  return (
    <div>
      <TabHeading>
        {components.length} pezz{components.length === 1 ? 'o' : 'i'}
      </TabHeading>
      {top.map(c => (
        <div key={c.id}>
          <ComponentRow
            component={c}
            {...infoOf(c.id)}
            childCount={(childrenOf[c.id] || []).length}
            onOpen={() => setOpenId(c.id)}
          />
          {(childrenOf[c.id] || []).map(k => (
            <ComponentRow
              key={k.id}
              component={k}
              {...infoOf(k.id)}
              nested
              onOpen={() => setOpenId(k.id)}
            />
          ))}
        </div>
      ))}
      <div className="border-b" style={{ borderColor: 'var(--color-border-subtle)' }} />
      {canEdit && (
        <TabActionRow icon={Plus} label="Aggiungi pezzo"
          onClick={() => { haptic.light(); onAddComponent?.(null) }} />
      )}
    </div>
  )
}
