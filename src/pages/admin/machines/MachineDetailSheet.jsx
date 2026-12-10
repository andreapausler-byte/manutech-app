import { useState, useEffect, useMemo } from 'react'
import { useDraggable } from '../../../hooks/useDraggable'
import { STATUS, SEVERITY, timeAgo, isReportOpen, isTerminalStatus } from '../../../lib/constants'
import { getClosure, closureOutcome, closureCauseText, closureActionText } from '../../../lib/closure'
import { useV6Navigate } from '../../../contexts/V6NavigateContext'
import { db } from '../../../lib/supabase'
import { Badge } from '../../../components/ui'
import {
  Edit, Trash2, FileText, Video, Cog, X, QrCode, Download, Camera,
  Calendar, Hash, Factory, Building, ClipboardList, ChevronRight, ChevronLeft,
  Wrench, Shield, Plus, Play, Upload, Activity, LayoutDashboard,
  AlertTriangle, Clock, Filter, Package, FolderOpen,
  Star, Sparkles, BookOpen, Image as ImageIcon, FileSignature, ShieldCheck, Archive,
} from 'lucide-react'
import MachineDocumentationTab from './MachineDocumentationTab'
import MachineComponentsTab from './MachineComponentsTab'
import { useMachineMedia } from '../../../hooks/useMachineMedia'
import AISummaryCard from '../../../components/assistant/AISummaryCard'
import ComponentPill from '../../../components/machines/ComponentPill'
import LogAttachmentsList from '../../../components/machines/LogAttachmentsList'
import { getLogRecord } from '../../../lib/maintenanceLog'
import { planDaysLeft, dueLabel } from '../../../lib/maintenanceStatus'
import FolderGlyph from './FolderGlyph'
import MachineKindIcon from '../../../components/icons/MachineKindIcon'
import { machineCover } from '../../../lib/machineVisual'
import { MACHINE_DOC_CATEGORIES } from '../../../lib/machineDocCategories'
import CompletenessRow from './CompletenessRow'

// Giorni di calendario italiani, come in tutta l'app (lib/maintenanceStatus).
// Qui restano solo i colori di questa schermata.
function getTrafficLight(plan, lastLog) {
  const daysLeft = planDaysLeft(plan, lastLog)
  const label = dueLabel(daysLeft)
  if (daysLeft <= 0) return { label, color: '#ef4444', daysLeft }
  if (daysLeft <= 7) return { label, color: '#f59e0b', daysLeft }
  return { label, color: '#22c55e', daysLeft }
}

const healthColors = {
  ottimo: { bg: '#22c55e', ring: '#22c55e40' },
  buono: { bg: '#7c6aff', ring: '#7c6aff40' },
  attenzione: { bg: '#f59e0b', ring: '#f59e0b40' },
  critico: { bg: '#ef4444', ring: '#ef444440' },
}

const healthLabels = {
  ottimo: 'Ottimo',
  buono: 'Buono',
  attenzione: 'Attenzione',
  critico: 'Critico',
}

// ── System status derivato dall'assessment per il banner hero ──
function getSystemStatus(assessment, criticalReports, activeReports) {
  if (criticalReports.length > 0) {
    return { label: 'CRITICO', color: '#ef4444', bgClass: 'bg-red-500/10', borderClass: 'border-red-500/30', dotClass: 'bg-red-500' }
  }
  if (!assessment) {
    return { label: 'NON VALUTATO', color: '#64748b', bgClass: 'bg-slate-500/10', borderClass: 'border-slate-500/30', dotClass: 'bg-slate-500' }
  }
  if (assessment.status === 'ottimo') {
    return { label: 'OPERATIVO', color: '#22c55e', bgClass: 'bg-emerald-500/10', borderClass: 'border-emerald-500/30', dotClass: 'bg-emerald-500' }
  }
  if (assessment.status === 'buono') {
    return { label: 'OPERATIVO', color: '#22c55e', bgClass: 'bg-emerald-500/10', borderClass: 'border-emerald-500/30', dotClass: 'bg-emerald-500' }
  }
  if (assessment.status === 'attenzione' || activeReports.length > 0) {
    return { label: 'ATTENZIONE', color: '#f59e0b', bgClass: 'bg-amber-500/10', borderClass: 'border-amber-500/30', dotClass: 'bg-amber-500' }
  }
  return { label: 'CRITICO', color: '#ef4444', bgClass: 'bg-red-500/10', borderClass: 'border-red-500/30', dotClass: 'bg-red-500' }
}

// ── Overview Tab: hero banner, health index, specs, severity, next maintenance, last log ──
function OverviewTab({
  sel, assessment, assessmentLoading,
  activeReports, criticalReports, machineReports,
  plans, logs, nextMaintenance, components,
  onOpenReport, onOpenPlanForm, onOpenLogForm, setDetailTab,
}) {
  // ── Severity distribution ──
  const severityBreakdown = useMemo(() => {
    const counts = { critica: 0, alta: 0, media: 0, bassa: 0 }
    activeReports.forEach(r => {
      if (counts[r.severity] !== undefined) counts[r.severity] += 1
    })
    const max = Math.max(1, counts.critica, counts.alta, counts.media, counts.bassa)
    return [
      { key: 'critica', label: 'Critica', value: counts.critica, color: '#ef4444', pct: (counts.critica / max) * 100 },
      { key: 'alta',    label: 'Alta',    value: counts.alta,    color: '#f97316', pct: (counts.alta / max) * 100 },
      { key: 'media',   label: 'Media',   value: counts.media,   color: '#f59e0b', pct: (counts.media / max) * 100 },
      { key: 'bassa',   label: 'Bassa',   value: counts.bassa,   color: '#22c55e', pct: (counts.bassa / max) * 100 },
    ]
  }, [activeReports])

  // ── Last intervention (log più recente) ──
  const lastLog = useMemo(() => {
    if (!logs || logs.length === 0) return null
    const sorted = [...logs].sort((a, b) => new Date(b.performed_at || b.created_at) - new Date(a.performed_at || a.created_at))
    return sorted[0]
  }, [logs])

  // ── Dati per il riassunto AI dello storico macchina ──
  // Proiezione compatta: segnalazioni recenti + manutenzioni recenti.
  const aiHistoryItems = useMemo(() => {
    const fmt = (d) => { try { return d ? new Date(d).toLocaleDateString('it-IT') : null } catch { return null } }
    const reps = (machineReports || [])
      .slice()
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
      .slice(0, 25)
      .map(r => ({
        elemento: 'segnalazione',
        titolo: r.title || '(senza titolo)',
        severita: r.severity || null,
        stato: r.status || null,
        tipo: r.type || null,
        data: fmt(r.created_at),
        causa_radice: r.closure_root_cause || null,
        azione: r.closure_action || null,
      }))
    const maint = (logs || [])
      .slice()
      .sort((a, b) => new Date(b.performed_at || b.created_at || 0) - new Date(a.performed_at || a.created_at || 0))
      .slice(0, 15)
      .map(l => ({
        elemento: 'manutenzione',
        titolo: l.title || l.description || '(intervento)',
        data: fmt(l.performed_at || l.created_at),
        eseguito_da: l.performed_by_name || null,
        ricambi: l.parts_replaced || null,
      }))
    return [...reps, ...maint]
  }, [machineReports, logs])

  const aiHistoryMeta = {
    macchina: sel.name,
    matricola: sel.serial_number,
    produttore: sel.manufacturer,
    modello: sel.model,
    criticita: sel.criticality,
    totale_segnalazioni: machineReports.length,
  }

  // ── Stats derivati ──
  const totalReports = machineReports.length
  const resolvedReports = totalReports - activeReports.length
  const resolveRate = totalReports > 0 ? Math.round((resolvedReports / totalReports) * 100) : null

  const systemStatus = getSystemStatus(assessment, criticalReports, activeReports)
  const healthScore = assessment?.health_score ?? null
  const healthDashArray = 452
  const healthDashOffset = healthScore != null ? healthDashArray * (1 - healthScore / 100) : healthDashArray

  // ── Tech specs (filtrati a quelli valorizzati) ──
  const specs = [
    { label: 'Produttore',     value: sel.manufacturer },
    { label: 'Modello',        value: sel.model },
    { label: 'Seriale',        value: sel.serial_number },
    { label: 'Anno',           value: sel.year },
    { label: 'Reparto',        value: sel.department },
    { label: 'Posizione',      value: sel.location },
    { label: 'Criticità',      value: sel.criticality },
    { label: 'Stato',          value: sel.status },
    { label: 'Dati di targa',  value: sel.nameplate?.text },
    { label: 'Aggiunta da',    value: sel.created_by_name ? `${sel.created_by_name}${sel.reviewed_at ? '' : ' · da rivedere'}` : null },
  ].filter(s => s.value != null && s.value !== '')

  return (
    <div className="space-y-5! animate-fade-in">
      {/* ── Hero banner: nome + zona + badge stato ── */}
      <div
        className="rounded-2xl px-5! py-4! flex items-center justify-between gap-4"
        style={{
          background: 'linear-gradient(135deg, rgba(59,130,246,0.08), rgba(16,185,129,0.04))',
          border: '1px solid var(--color-border)',
        }}
      >
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-themed truncate">{sel.name}</h2>
          <p className="text-xs text-muted mt-0.5!">
            {[sel.department, sel.location].filter(Boolean).join(' · ') || 'Telemetria in tempo reale'}
          </p>
        </div>
        <div className={`flex items-center gap-2.5 px-4! py-2! rounded-full border ${systemStatus.bgClass} ${systemStatus.borderClass} shrink-0`}>
          <span className={`w-2 h-2 rounded-full ${systemStatus.dotClass} animate-pulse`} />
          <span className="text-[11px] font-bold tracking-wider" style={{ color: systemStatus.color }}>
            {systemStatus.label}
          </span>
        </div>
      </div>

      {/* ── Riassunto AI dello storico macchina ── */}
      <AISummaryCard
        kind="machine_history"
        buttonLabel="Riassunto storico AI"
        emptyHint="Nessuno storico (segnalazioni o manutenzioni) da riassumere per questa macchina."
        items={aiHistoryItems}
        meta={aiHistoryMeta}
      />

      {/* ── Main grid ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">

        {/* ─── Sinistra: Specs + Severity ─── */}
        <div className="lg:col-span-7 space-y-4!">

          {/* Technical Specifications */}
          <div className="bg-surface-2 rounded-2xl p-5! border border-token">
            <div className="flex items-center gap-2 mb-4!">
              <Hash size={15} className="text-muted" />
              <h3 className="text-sm font-bold text-themed uppercase tracking-wider">Specifiche tecniche</h3>
            </div>
            {specs.length === 0 ? (
              <p className="text-xs text-faint italic">Nessuna specifica tecnica inserita. Usa il pulsante modifica per aggiungerne.</p>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-y-4 gap-x-6">
                {specs.map((s, i) => (
                  <div key={s.label} className={i < specs.length - (specs.length % 3 || 3) ? 'pb-3 border-b border-white/5' : ''}>
                    <span className="block text-[10px] text-faint font-bold uppercase mb-1! tracking-wider">{s.label}</span>
                    <span className="text-sm font-medium text-themed capitalize">{String(s.value)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Severity Distribution */}
          <div className="bg-surface-2 rounded-2xl p-5! border border-token">
            <div className="flex items-center justify-between mb-4!">
              <div className="flex items-center gap-2">
                <AlertTriangle size={15} className="text-muted" />
                <h3 className="text-sm font-bold text-themed uppercase tracking-wider">Distribuzione severità</h3>
              </div>
              <span className="text-[11px] text-faint">
                {activeReports.length} segnalazion{activeReports.length === 1 ? 'e' : 'i'} attiv{activeReports.length === 1 ? 'a' : 'e'}
              </span>
            </div>
            <div className="space-y-3!">
              {severityBreakdown.map(s => (
                <div key={s.key}>
                  <div className="flex justify-between text-xs mb-1.5!">
                    <span className="text-secondary">{s.label}</span>
                    <span className="font-bold" style={{ color: s.value > 0 ? s.color : 'var(--color-text-muted)' }}>
                      {s.value}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--color-surface-3)' }}>
                    <div
                      className="h-full transition-all duration-500"
                      style={{ width: `${s.value > 0 ? Math.max(5, s.pct) : 0}%`, background: s.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
            {totalReports > 0 && (
              <div className="mt-4! pt-3! border-t border-white/5 flex items-center justify-between text-[11px]">
                <span className="text-faint">Tasso di risoluzione storico</span>
                <span className="font-bold text-emerald-400">{resolveRate}%</span>
              </div>
            )}
          </div>
        </div>

        {/* ─── Destra: Health Index + Quick Actions ─── */}
        <div className="lg:col-span-5 space-y-4!">

          {/* Health Index Circular */}
          <div className="bg-surface-2 rounded-2xl p-5! border border-token flex flex-col">
            <div className="flex items-center justify-between mb-2!">
              <h3 className="text-sm font-bold text-themed uppercase tracking-wider">Health Index</h3>
              <Activity size={15} className="text-cyan-400" />
            </div>
            <div className="relative flex items-center justify-center py-4!">
              <svg className="w-40 h-40 -rotate-90" viewBox="0 0 160 160" aria-hidden="true">
                <circle cx="80" cy="80" r="72" fill="transparent" stroke="var(--color-surface-3)" strokeWidth="8" />
                {healthScore != null && (
                  <circle
                    cx="80" cy="80" r="72"
                    fill="transparent"
                    stroke={healthColors[assessment.status]?.bg || '#3b82f6'}
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={healthDashArray}
                    strokeDashoffset={healthDashOffset}
                    style={{ filter: `drop-shadow(0 0 8px ${healthColors[assessment.status]?.bg || '#3b82f6'}80)`, transition: 'stroke-dashoffset 0.8s ease' }}
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                {assessmentLoading ? (
                  <div className="w-6 h-6 border-2 border-cyan-400/30 border-t-cyan-400 rounded-full animate-spin" />
                ) : healthScore != null ? (
                  <>
                    <span className="text-4xl font-black text-themed leading-none">{healthScore}%</span>
                    <span className="text-[10px] text-faint font-bold uppercase mt-1! tracking-wider">
                      {healthLabels[assessment.status] || assessment.status}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-2xl font-bold text-faint leading-none">N/D</span>
                    <span className="text-[10px] text-faint uppercase mt-1!">Nessun dato</span>
                  </>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2!">
              <div className="bg-white/5 p-3! rounded-xl border border-white/5">
                <span className="block text-[9px] text-faint font-bold uppercase mb-0.5! tracking-wider">Piani</span>
                <span className="text-lg font-black text-violet-400">{plans.length}</span>
              </div>
              <div className="bg-white/5 p-3! rounded-xl border border-white/5">
                <span className="block text-[9px] text-faint font-bold uppercase mb-0.5! tracking-wider">Componenti</span>
                <span className="text-lg font-black text-cyan-400">{components.length}</span>
              </div>
            </div>
          </div>

          {/* Quick action: request intervention */}
          <button
            onClick={() => onOpenLogForm?.()}
            className="w-full flex flex-col items-center justify-center gap-2 p-5! rounded-2xl transition-all border press-scale"
            style={{
              background: 'rgba(59,130,246,0.08)',
              borderColor: 'rgba(59,130,246,0.3)',
              color: 'var(--color-primary)',
            }}
          >
            <Wrench size={24} />
            <span className="font-bold text-[11px] tracking-wider uppercase">Registra intervento</span>
          </button>
        </div>
      </div>

      {/* ── Bottom row: Next maintenance + Last log ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

        {/* Next maintenance */}
        <div className="bg-surface-2 rounded-2xl p-5! border border-token flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[10px] text-faint font-bold uppercase mb-1! tracking-wider">Prossima manutenzione</p>
            {nextMaintenance ? (
              <>
                <h4 className="text-sm font-bold text-themed truncate">{nextMaintenance.name}</h4>
                <p className="text-xs mt-0.5!" style={{ color: nextMaintenance.color }}>{nextMaintenance.label}</p>
              </>
            ) : (
              <h4 className="text-sm font-bold text-faint">Nessun piano attivo</h4>
            )}
          </div>
          {nextMaintenance ? (
            <button
              onClick={() => setDetailTab('plans')}
              aria-label="Gestisci piani manutenzione"
              className="w-11 h-11 rounded-full flex items-center justify-center text-white press-scale shrink-0"
              style={{
                background: 'var(--color-primary)',
                boxShadow: '0 0 15px var(--color-primary-glow)',
              }}
            >
              <Play size={18} fill="currentColor" />
            </button>
          ) : (
            <button
              onClick={() => onOpenPlanForm?.()}
              className="w-11 h-11 rounded-full flex items-center justify-center text-muted border border-token press-scale shrink-0 hover:text-primary"
              aria-label="Crea piano manutenzione"
            >
              <Plus size={18} />
            </button>
          )}
        </div>

        {/* Last log */}
        <div className="bg-surface-2 rounded-2xl p-5! border border-token flex items-center gap-4">
          {lastLog ? (
            <>
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 flex items-center justify-center shrink-0">
                <CheckCircleIcon />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] text-faint font-bold uppercase mb-0.5! tracking-wider">Ultimo intervento</p>
                <h4 className="text-sm font-bold text-themed truncate">
                  {lastLog.title || lastLog.description || 'Intervento registrato'}
                </h4>
                <p className="text-[11px] text-faint mt-0.5!">
                  {lastLog.performed_by_name || '—'} · {timeAgo(lastLog.performed_at || lastLog.created_at)}
                </p>
              </div>
              <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 px-2! py-1! rounded-full shrink-0">
                COMPLETATO
              </span>
            </>
          ) : (
            <>
              <div className="w-10 h-10 rounded-xl bg-surface-3 flex items-center justify-center shrink-0">
                <Clock size={18} className="text-faint" />
              </div>
              <div className="flex-1">
                <p className="text-[10px] text-faint font-bold uppercase mb-0.5! tracking-wider">Ultimo intervento</p>
                <h4 className="text-sm font-bold text-faint">Nessun intervento registrato</h4>
              </div>
            </>
          )}
        </div>
      </div>

      {/* ── Recent active reports ── */}
      {activeReports.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-3!">
            <p className="text-sm font-semibold text-muted flex items-center gap-2">
              <ClipboardList size={15} /> Segnalazioni attive recenti
            </p>
            {activeReports.length > 3 && (
              <button onClick={() => setDetailTab('reports')} className="text-xs hover:underline flex items-center gap-1" style={{ color: 'var(--color-primary)' }}>
                Vedi tutte ({activeReports.length}) <ChevronRight size={12} />
              </button>
            )}
          </div>
          <div className="flex flex-col gap-2">
            {activeReports.slice(0, 3).map(r => {
              const s = STATUS[r.status] || STATUS.aperta
              const sv = SEVERITY[r.severity] || SEVERITY.media
              const isCritical = r.severity === 'critica'
              return (
                <div key={r.id} onClick={() => onOpenReport?.(r)}
                  className={`flex items-start gap-4 p-4! bg-surface-2 rounded-2xl cursor-pointer hover:bg-surface-3 transition-all border ${isCritical ? 'border-red-500/30' : 'border-token'}`}>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-themed font-bold mb-1!">{r.title}</p>
                    {r.component_name && (
                      <ComponentPill name={r.component_name} size="xs" style={{ marginBottom: 6 }} />
                    )}
                    {r.description && <p className="text-xs text-faint line-clamp-2 leading-relaxed mb-2!">{r.description}</p>}
                    <p className="text-[11px] text-faint">{r.created_by_name} · {timeAgo(r.created_at)}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-bold px-3! py-1.5! rounded-lg" style={{ background: s.color + '18', color: s.color }}>
                      {s.icon} {s.label}
                    </span>
                    <span className="text-xs font-bold px-3! py-1.5! rounded-lg" style={{ background: sv.color + '18', color: sv.color }}>
                      {sv.label}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// ──────────────────────────────────────────────────────────────
// DocsLeftTree: tree inline nel left-rail della scheda macchina.
// Mostra le 7 cartelle (con count + icona-folder colorata) + 3 filtri
// rapidi (Preferiti / Recenti / Indicizzati AI). Click su un nodo
// porta al tab Documentazione filtrato. Tree e' sempre visibile, la
// selezione si evidenzia solo quando il tab attivo e' 'docs'.
// ──────────────────────────────────────────────────────────────
// Le cartelle, nell'ordine di lib/machineDocCategories (la stessa lista
// che la RPC accetta).
const DOCS_TREE_ITEMS = MACHINE_DOC_CATEGORIES
const F_MONO = "'DM Mono', 'JetBrains Mono', ui-monospace, monospace"
const GOLD = '#e0a82e'
// Cartella virtuale dei file con una categoria che non esiste: stesso id
// che usa il tab Documentazione.
const UNFILED = '__senza_cartella'

// Icona della cartella nel tree: la stessa delle cartelle della
// Documentazione (folderLook), grigia quando la cartella è vuota.
function TreeIcon({ category, empty }) {
  return <FolderGlyph category={category} size={14} plain muted={empty} />
}

function DocsLeftTree({ attachments, fieldMediaCount = 0, detailTab, docsFolder, docsTypeFilter, onSelectFolder, onSelectFilter }) {
  // Conteggi per cartella (foto legacy senza category vanno in 'foto')
  const counts = {}
  for (const item of DOCS_TREE_ITEMS) counts[item.id] = 0
  let unfiled = 0
  for (const a of attachments) {
    const id = a.category || (a.type === 'image' ? 'foto' : null)
    if (id && counts[id] != null) counts[id]++
    else unfiled++
  }
  // Le foto arrivate da chat, segnalazioni e interventi non sono ancora
  // attachments: entrano nel conteggio della Galleria Foto perche' e' li'
  // che l'admin le trova.
  counts.foto = (counts.foto || 0) + fieldMediaCount
  const favoritesCount = attachments.filter(a => a.is_favorite).length
  const recentsCount = attachments.filter(a => a.uploaded_at).length
  const indexedCount = attachments.filter(a => a.type === 'pdf').length
  const isDocsTab = detailTab === 'docs'

  return (
    <div className="flex flex-col mt-0.5! ml-1.5! pl-0.5!"
      style={{ borderLeft: '1px dashed var(--color-border)' }}>
      {/* "Tutto" — root */}
      <button
        onClick={() => onSelectFilter('all')}
        className={`flex items-center gap-1.5 cursor-pointer transition-colors text-left ${
          isDocsTab && !docsFolder && docsTypeFilter === 'all' ? 'border-l-2' : 'border-l-2 border-transparent'
        }`}
        style={{
          padding: '4px 6px',
          fontFamily: "'Barlow Condensed', system-ui, sans-serif",
          fontWeight: 600, fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.4px',
          color: isDocsTab && !docsFolder && docsTypeFilter === 'all' ? GOLD : 'var(--color-text)',
          background: isDocsTab && !docsFolder && docsTypeFilter === 'all' ? 'var(--color-surface-2)' : 'transparent',
          borderLeftColor: isDocsTab && !docsFolder && docsTypeFilter === 'all' ? GOLD : 'transparent',
        }}
      >
        <span className="w-2 text-[9px]" style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>▾</span>
        <FolderOpen size={14} className="shrink-0" style={{ color: GOLD, opacity: attachments.length === 0 ? 0.45 : 1 }} fill="currentColor" />
        <span className="flex-1 truncate">Tutto</span>
        <span className="text-[9px] px-1.5! py-px!"
          style={{
            fontFamily: F_MONO,
            background: attachments.length > 0 ? 'rgba(42,157,110,0.18)' : 'transparent',
            color: attachments.length > 0 ? 'var(--color-primary-light, #3db685)' : 'var(--color-text-faint)',
            borderRadius: 8, minWidth: 14, textAlign: 'center',
          }}>{attachments.length}</span>
      </button>

      {/* Sub-cartelle */}
      <div className="flex flex-col pl-2.5!">
        {DOCS_TREE_ITEMS.map(item => {
          const active = isDocsTab && docsFolder === item.id
          const count = counts[item.id] || 0
          return (
            <button key={item.id}
              onClick={() => onSelectFolder(item.id)}
              className="flex items-center gap-1.5 cursor-pointer transition-colors text-left"
              style={{
                padding: '4px 6px',
                fontSize: 11,
                color: active ? GOLD : 'var(--color-text-muted)',
                background: active ? 'var(--color-surface-2)' : 'transparent',
                borderLeft: active ? `2px solid ${GOLD}` : '2px solid transparent',
              }}
              onMouseEnter={(e) => { if (!active) { e.currentTarget.style.background = 'var(--color-surface-1)'; e.currentTarget.style.color = 'var(--color-text)' } }}
              onMouseLeave={(e) => { if (!active) { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--color-text-muted)' } }}>
              <span className="w-2 text-[9px]" style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>·</span>
              <TreeIcon category={item.id} empty={count === 0} />
              <span className="flex-1 truncate">{item.label}</span>
              <span className="text-[9px] px-1! py-px!"
                style={{
                  fontFamily: F_MONO,
                  background: count > 0 ? 'rgba(42,157,110,0.18)' : 'transparent',
                  color: count > 0 ? 'var(--color-primary-light, #3db685)' : 'var(--color-text-faint)',
                  borderRadius: 8, minWidth: 14, textAlign: 'center',
                }}>{count}</span>
            </button>
          )
        })}
        {/* File con una cartella che non esiste (il vecchio modulo li
            salvava come «pdf» o «video»): si vedono qui e si spostano. */}
        {unfiled > 0 && (
          <button onClick={() => onSelectFolder(UNFILED)}
            className="flex items-center gap-1.5 cursor-pointer transition-colors text-left"
            style={{
              padding: '4px 6px', fontSize: 11,
              color: '#f59e0b',
              background: isDocsTab && docsFolder === UNFILED ? 'var(--color-surface-2)' : 'transparent',
              borderLeft: isDocsTab && docsFolder === UNFILED ? '2px solid #f59e0b' : '2px solid transparent',
            }}>
            <span className="w-2" />
            <AlertTriangle size={13} className="shrink-0" />
            <span className="flex-1 truncate">Senza cartella</span>
            <span className="text-[9px] px-1! py-px!" style={{ fontFamily: F_MONO, borderRadius: 8, background: 'rgba(245,158,11,0.18)' }}>{unfiled}</span>
          </button>
        )}
      </div>

      {/* Filtri rapidi */}
      <div className="flex flex-col gap-0.5 mt-1.5! pt-1.5!"
        style={{ borderTop: '1px dashed var(--color-border)' }}>
        <div className="px-1.5! text-[9px] uppercase tracking-[0.1em]"
          style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>
          Filtri rapidi
        </div>
        {[
          { id: 'favorites', label: 'Preferiti', count: favoritesCount, icon: <Star size={10} fill={GOLD} stroke={GOLD} />,
            color: GOLD, bg: 'rgba(224,168,46,0.18)' },
          { id: 'all', label: 'Recenti', count: recentsCount, icon: <Clock size={10} className="text-emerald-400" />,
            color: 'var(--color-primary-light, #3db685)', bg: 'rgba(42,157,110,0.18)' },
          { id: 'pdf', label: 'Indicizzati AI', count: indexedCount, icon: <Sparkles size={10} className="text-violet-400" fill="currentColor" />,
            color: '#8b6ff5', bg: 'rgba(139,111,245,0.18)' },
        ].map(f => {
          // active solo se siamo nel tab docs E nessuna cartella E typeFilter combacia
          const active = isDocsTab && !docsFolder && docsTypeFilter === f.id
          return (
            <button key={f.label}
              onClick={() => onSelectFilter(f.id)}
              className="flex items-center gap-1.5 cursor-pointer transition-colors text-left"
              style={{
                padding: '4px 6px',
                fontSize: 10,
                color: active ? f.color : 'var(--color-text-muted)',
                background: active ? 'var(--color-surface-2)' : 'transparent',
                borderLeft: active ? `2px solid ${f.color}` : '2px solid transparent',
              }}
              onMouseEnter={(e) => { if (!active) { e.currentTarget.style.background = 'var(--color-surface-1)'; e.currentTarget.style.color = 'var(--color-text)' } }}
              onMouseLeave={(e) => { if (!active) { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--color-text-muted)' } }}>
              <span className="w-2" />
              {f.icon}
              <span className="flex-1 truncate">{f.label}</span>
              <span className="text-[9px] px-1! py-px!"
                style={{
                  fontFamily: F_MONO,
                  background: f.count > 0 ? f.bg : 'transparent',
                  color: f.count > 0 ? f.color : 'var(--color-text-faint)',
                  borderRadius: 8, minWidth: 14, textAlign: 'center',
                }}>{f.count}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// Piccolo helper SVG per la checkmark nel last log card
function CheckCircleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
      <polyline points="22 4 12 14.01 9 11.01" />
    </svg>
  )
}

// Una riga per le concluse: causa → azione, oppure cosa manca.
function ResolutionLine({ report }) {
  const outcome = closureOutcome(report)
  if (outcome === 'senza') {
    return <p className="text-[11px] text-faint italic">Chiusa senza intervento</p>
  }
  const c = getClosure(report)
  return (
    <p className="text-[11px] line-clamp-2 leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
      <span style={{ color: 'var(--color-text-faint)' }}>Causa:</span> {closureCauseText(c) || <em className="text-faint">non indicata</em>}
      {' · '}
      <span style={{ color: 'var(--color-text-faint)' }}>Azione:</span> {closureActionText(c) || <em className="text-faint">non indicata</em>}
      {outcome === 'da_completare' && <span style={{ color: '#f59e0b' }}> · da completare</span>}
    </p>
  )
}

export default function MachineDetailSheet({
  sel, plans, logs, planLastLogs, reports,
  components = [],
  detailTab, setDetailTab,
  onClose, onEdit, onDelete, onDownloadQR, onOpenReport,
  onOpenPlanForm, onDeletePlan, onOpenLogForm, onEditLog, onDeleteLog, onOpenLog,
  onHandleCSVFile,
  onOpenComponentForm, onDeleteComponent,
  onUploadComponentFile, onSetAttachmentComponent,
  componentUploading = false,
  onUploadToMachine, onUploadFilesToMachine, onRemoveAttachment, onToggleFavoriteAttachment, onSaveField,
  onSetAttachmentCategory, onRenameAttachment, uploadProgress = null,
  onToggleMachineMedia,
  initialDocsFolder = null,
  onOpenAssistant,
  reindexing = false,
  // Frecce per la macchina prima e dopo nell'elenco: { index, total, prev, next, keys }
  nav = null, onNavigate, openedByArrows = false,
}) {
  const navigate = useV6Navigate()
  // La foto della scheda, se no la prima della Galleria (v5.46)
  const cover = machineCover(sel)
  const machineReports = useMemo(() =>
    // Per id; per nome solo i ticket vecchi senza id (una macchina
    // rinominata si tiene le sue segnalazioni).
    reports.filter(r => (r.machine_id ? r.machine_id === sel.id : r.machine === sel.name)).sort((a, b) => {
      const aActive = isReportOpen(a) ? 0 : 1
      const bActive = isReportOpen(b) ? 0 : 1
      if (aActive !== bActive) return aActive - bActive
      return new Date(b.created_at) - new Date(a.created_at)
    }),
    [reports, sel.id, sel.name]
  )

  const activeReports = useMemo(() => machineReports.filter(isReportOpen), [machineReports])
  const criticalReports = useMemo(() => activeReports.filter(r => r.severity === 'critica' || r.severity === 'alta'), [activeReports])

  // Feed media della macchina (chat, segnalazioni, log, interventi): stesso
  // hook del mobile. Serve sia al tree (conteggio Galleria Foto) sia al tab
  // Documentazione, quindi vive qui e scende come prop — una fetch sola.
  const { items: mediaItems, loading: mediaLoading } = useMachineMedia(sel)
  const fieldMedia = useMemo(() => mediaItems.filter(i => !i.is_featured), [mediaItems])

  // Health score assessment
  const [assessment, setAssessment] = useState(null)
  const [assessmentLoading, setAssessmentLoading] = useState(true)

  useEffect(() => {
    if (!sel?.id) return
    setAssessmentLoading(true)
    db.fetchMachineAssessments(sel.org_id, sel.id)
      .then(result => {
        const a = result?.assessments?.find(a => a.machine_id === sel.id)
        setAssessment(a || null)
      })
      .catch(() => setAssessment(null))
      .finally(() => setAssessmentLoading(false))
  }, [sel?.id])

  // Escape to close. Con la galleria foto aperta, Escape chiude solo quella.
  useEffect(() => {
    const handler = (e) => {
      if (e.key !== 'Escape' || document.querySelector('[data-lightbox]')) return
      onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  // Report status filter
  const [reportFilter, setReportFilter] = useState('all')

  // Stato del tab Documentazione, lifted qui cosi' il tree nel left-rail
  // puo' guidare la navigazione del pannello docs (cartella corrente +
  // filter chip attivo: 'all' | 'pdf' | 'image' | 'favorites').
  const [docsFolder, setDocsFolder] = useState(initialDocsFolder)
  const [docsTypeFilter, setDocsTypeFilter] = useState('all')
  const handleDocsFolder = (id) => { setDocsFolder(id); setDocsTypeFilter('all'); setDetailTab('docs') }

  // Macchina prima e dopo: frecce nella testata e tasti ← →. I tasti non
  // valgono mentre si scrive, con la galleria foto aperta (le frecce lì
  // sfogliano le foto) o con un'altra finestra sopra la scheda.
  const goTo = (step) => {
    if (!nav || !onNavigate || !(step < 0 ? nav.prev : nav.next)) return
    onNavigate(step, docsFolder)
  }
  const navKeys = !!nav?.keys
  const hasPrev = !!nav?.prev
  const hasNext = !!nav?.next
  useEffect(() => {
    if (!navKeys || !onNavigate) return
    const handler = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[data-lightbox]')) return
      const step = e.key === 'ArrowLeft' ? -1 : 1
      if (step < 0 ? !hasPrev : !hasNext) return
      e.preventDefault()
      onNavigate(step, docsFolder)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [navKeys, hasPrev, hasNext, onNavigate, docsFolder])
  const handleDocsFilter = (filter) => { setDocsFolder(null); setDocsTypeFilter(filter); setDetailTab('docs') }
  const filteredReports = useMemo(() => {
    if (reportFilter === 'all') return machineReports
    return machineReports.filter(r => r.status === reportFilter)
  }, [machineReports, reportFilter])

  // Quick stats
  const nextMaintenance = useMemo(() => {
    if (plans.length === 0) return null
    let closest = null
    for (const plan of plans) {
      const light = getTrafficLight(plan, planLastLogs[plan.id])
      if (!closest || light.daysLeft < closest.daysLeft) {
        closest = { ...light, name: plan.name }
      }
    }
    return closest
  }, [plans, planLastLogs])

  const healthColor = assessment ? (healthColors[assessment.status]?.bg || '#6b7280') : '#6b7280'
  const { position, dragProps } = useDraggable()

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center" style={{ paddingTop: '5vh' }} onClick={onClose}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" style={openedByArrows ? undefined : { animation: 'fadeIn 0.2s ease' }} />
      <div {...dragProps} className={`relative bg-surface-1 border border-token rounded-2xl w-full shadow-2xl overflow-hidden ${openedByArrows ? '' : 'animate-fade-in'}`}
        style={{ ...dragProps.style, maxWidth: 1200, height: '85vh', transform: `translate(${position.x}px, ${position.y}px)` }} onClick={e => e.stopPropagation()}>

        {/* ═══ HEADER ═══ */}
        <div className="flex items-center justify-between border-b border-token bg-surface-0/50" style={{ padding: '12px 20px' }}>
          <div className="flex items-center gap-3 min-w-0">
            {/* Health dot */}
            {assessment && (
              <div className="w-3 h-3 rounded-full shrink-0 animate-pulse" style={{ background: healthColor, boxShadow: `0 0 8px ${healthColor}60` }} />
            )}
            <Cog size={20} className="text-violet-400 shrink-0" />
            <h2 className="text-lg font-bold text-themed truncate">{sel.name}</h2>
            {sel.department && (
              <span className="text-xs text-faint px-2.5! py-1! bg-surface-2 rounded-lg shrink-0 font-medium">{sel.department}</span>
            )}
            {sel.manufacturer && (
              <span className="text-xs text-muted shrink-0">{sel.manufacturer}</span>
            )}
            {activeReports.length > 0 && (
              <span className={`text-xs font-bold px-2.5! py-1! rounded-lg shrink-0 ${criticalReports.length > 0 ? 'bg-red-500/15 text-red-400' : 'bg-amber-500/15 text-amber-400'}`}>
                {activeReports.length} segnalaz. attive
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {nav && (
              <div className="flex items-center rounded-lg border border-token bg-surface-1" style={{ marginRight: 8 }}>
                <button onClick={() => goTo(-1)} disabled={!nav.prev}
                  className="flex items-center gap-1 rounded-l-lg text-sm font-medium text-muted hover:text-themed hover:bg-white/10 transition-all disabled:opacity-30 disabled:pointer-events-none"
                  style={{ padding: '6px 8px' }}
                  title={nav.prev ? `Macchina precedente: ${nav.prev.name} (tasto ←)` : 'È la prima dell\'elenco'}
                  aria-label={nav.prev ? `Macchina precedente: ${nav.prev.name}` : 'Nessuna macchina precedente'}>
                  <ChevronLeft size={16} className="shrink-0" />
                  {nav.prev && <span className="hidden xl:inline truncate" style={{ maxWidth: 130 }}>{nav.prev.name}</span>}
                </button>
                <span className="text-xs text-faint font-mono tabular-nums border-x border-token" style={{ padding: '6px 8px' }}
                  title="Posizione nell'elenco dei macchinari">
                  {nav.index + 1} di {nav.total}
                </span>
                <button onClick={() => goTo(1)} disabled={!nav.next}
                  className="flex items-center gap-1 rounded-r-lg text-sm font-medium text-muted hover:text-themed hover:bg-white/10 transition-all disabled:opacity-30 disabled:pointer-events-none"
                  style={{ padding: '6px 8px' }}
                  title={nav.next ? `Macchina successiva: ${nav.next.name} (tasto →)` : 'È l\'ultima dell\'elenco'}
                  aria-label={nav.next ? `Macchina successiva: ${nav.next.name}` : 'Nessuna macchina successiva'}>
                  {nav.next && <span className="hidden xl:inline truncate" style={{ maxWidth: 130 }}>{nav.next.name}</span>}
                  <ChevronRight size={16} className="shrink-0" />
                </button>
              </div>
            )}
            <button onClick={() => onDownloadQR(sel)} className="flex items-center gap-1.5 px-3! py-2! rounded-lg text-sm font-medium text-muted hover:text-violet-400 hover:bg-violet-400/10 transition-all" title="Scarica QR Code">
              <QrCode size={15} />
            </button>
            <button onClick={() => onEdit(sel)} className="flex items-center gap-1.5 px-3! py-2! rounded-lg text-sm font-medium text-muted hover:text-amber-400 hover:bg-amber-400/10 transition-all">
              <Edit size={14} /> Modifica
            </button>
            {onDelete && (
              <button onClick={() => { if (confirm(`Eliminare il macchinario "${sel.name}"? Questa azione è irreversibile.`)) onDelete(sel.id) }}
                className="flex items-center gap-1.5 px-3! py-2! rounded-lg text-sm font-medium text-muted hover:text-red-400 hover:bg-red-500/10 transition-all"
                title="Elimina macchinario">
                <Trash2 size={14} /> Elimina
              </button>
            )}
            <button onClick={onClose} className="p-2! rounded-lg hover:bg-white/10 text-muted hover:text-white transition-all">
              <X size={22} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-0" style={{ height: 'calc(85vh - 57px)' }}>

          {/* ═══ SIDEBAR LEFT ═══ */}
          {/* Spaziature inline: il reset di index.css annulla p-* e space-y-* (vedi CLAUDE.md, Debito tecnico) */}
          <div className="col-span-3 border-r border-token overflow-y-auto flex flex-col *:shrink-0" style={{ padding: 14, gap: 14 }}>

            {/* Foto */}
            <div className="relative rounded-2xl overflow-hidden border border-token aspect-[4/3] shadow-lg">
              {cover ? (
                <img src={cover} alt="" className="w-full h-full object-cover" />
              ) : (
                <button onClick={() => onEdit(sel)}
                  className="w-full h-full flex flex-col items-center justify-center text-faint hover:text-violet-400 transition-all"
                  style={{ gap: 6, background: 'linear-gradient(160deg, var(--color-surface-2), var(--color-surface-1))' }}>
                  <MachineKindIcon machine={sel} size={120} />
                  <span className="text-xs flex items-center" style={{ gap: 4 }}><Camera size={12} /> Aggiungi foto</span>
                </button>
              )}
            </div>

            {/* Cosa manca: un clic su una voce porta dove si completa */}
            <CompletenessRow machine={sel} variant="list"
              onItemClick={(item) => (item.folder ? handleDocsFolder(item.folder) : onEdit(sel))} />

            {/* STATO SALUTE — 2 mini circular charts */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 px-1!">
                <span className="w-2 h-2 rounded-full bg-emerald-400" style={{ boxShadow: '0 0 6px #10b98180' }} />
                <p className="text-[10px] text-faint uppercase tracking-wider font-semibold">Stato Salute</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {/* Segnalazioni mini chart */}
                <button
                  onClick={() => setDetailTab('reports')}
                  className="bg-surface-2/50 rounded-2xl flex flex-col items-center hover:bg-surface-3 transition-all border border-token press-scale"
                  style={{ padding: 12 }}
                >
                  <div className="relative w-16 h-16 mb-1!">
                    <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                      <circle cx="18" cy="18" r="15.9" fill="none" stroke="currentColor" className="text-surface-3" strokeWidth="3" />
                      <circle cx="18" cy="18" r="15.9" fill="none" strokeWidth="3" strokeLinecap="round"
                        strokeDasharray={`${Math.min(activeReports.length * 25, 100)} 100`}
                        style={{
                          stroke: criticalReports.length > 0 ? '#ef4444' : activeReports.length > 0 ? '#f59e0b' : '#10b981',
                          filter: `drop-shadow(0 0 6px ${criticalReports.length > 0 ? '#ef4444' : activeReports.length > 0 ? '#f59e0b' : '#10b981'}60)`,
                        }}
                      />
                    </svg>
                    <span className="absolute inset-0 flex items-center justify-center text-xl font-bold text-themed">{activeReports.length}</span>
                  </div>
                  <p className="text-[9px] text-faint uppercase tracking-wider font-semibold truncate w-full text-center">Segnalazioni</p>
                  <p className="text-[9px] text-faint uppercase tracking-wider mt-1! opacity-60 truncate w-full text-center">Ultimo Interv.</p>
                </button>

                {/* Piani mini chart */}
                <button
                  onClick={() => setDetailTab('plans')}
                  className="bg-surface-2/50 rounded-2xl flex flex-col items-center hover:bg-surface-3 transition-all border border-token press-scale"
                  style={{ padding: 12 }}
                >
                  <div className="relative w-16 h-16 mb-1!">
                    <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                      <circle cx="18" cy="18" r="15.9" fill="none" stroke="currentColor" className="text-surface-3" strokeWidth="3" />
                      <circle cx="18" cy="18" r="15.9" fill="none" strokeWidth="3" strokeLinecap="round"
                        strokeDasharray={`${plans.length > 0 ? 75 : 0} 100`}
                        style={{
                          stroke: nextMaintenance?.color || '#ef4444',
                          filter: `drop-shadow(0 0 6px ${nextMaintenance?.color || '#ef4444'}60)`,
                        }}
                      />
                    </svg>
                    <span className="absolute inset-0 flex items-center justify-center text-xl font-bold text-themed">{plans.length}</span>
                  </div>
                  <p className="text-[9px] text-faint uppercase tracking-wider font-semibold truncate w-full text-center">Piani</p>
                  <p className="text-[9px] text-faint uppercase tracking-wider mt-1! opacity-60 truncate w-full text-center">Prossima Scad.</p>
                </button>
              </div>
            </div>

            {/* Scheda Tecnica */}
            <div className="flex flex-col gap-2">
              <p className="text-[10px] text-faint uppercase tracking-wider font-semibold px-1!">Scheda Tecnica</p>
              <div className="bg-surface-2/50 rounded-2xl border border-token overflow-hidden">
                {(() => {
                  const rows = [
                    { icon: Factory, label: 'Costruttore', value: sel.manufacturer },
                    { icon: Cog, label: 'Modello', value: sel.model },
                    { icon: Hash, label: 'Serial', value: sel.serial_number },
                    { icon: Calendar, label: 'Anno', value: sel.year },
                    { icon: Building, label: 'Reparto', value: sel.department },
                    { icon: Hash, label: 'Targa', value: sel.nameplate?.text },
                  ].filter(f => f.value)
                  if (rows.length === 0) {
                    return <p className="text-xs text-faint text-center" style={{ padding: '12px 8px' }}>Nessun dato tecnico. <button onClick={() => onEdit(sel)} className="text-violet-400 underline">Compila</button></p>
                  }
                  return rows.map(({ icon: Icon, label, value }, i) => (
                    <div key={label} className={`flex items-center justify-between ${i < rows.length - 1 ? 'border-b border-token' : ''}`} style={{ padding: '8px 12px' }}>
                      <div className="flex items-center gap-2 text-faint">
                        <Icon size={13} />
                        <span className="text-xs">{label}</span>
                      </div>
                      <span className="text-xs text-themed font-semibold truncate ml-2!" style={{ fontFamily: 'JetBrains Mono, monospace' }}>{value}</span>
                    </div>
                  ))
                })()}
              </div>
            </div>

            {/* Documentazione + tree cartelle */}
            <div className="flex flex-col gap-2">
              <p className="text-[10px] text-faint uppercase tracking-wider font-semibold px-1!">Documentazione</p>
              <button
                onClick={() => { setDetailTab('docs'); setDocsFolder(null); setDocsTypeFilter('all') }}
                style={{ padding: '10px 12px' }}
                className={`w-full flex items-center gap-2.5 rounded-2xl border text-left transition-all ${
                  detailTab === 'docs' && !docsFolder && docsTypeFilter === 'all'
                    ? 'bg-surface-3 border-amber-500/40'
                    : 'bg-surface-2/50 border-token hover:bg-surface-3'
                }`}
              >
                <FolderOpen size={16} className="text-amber-400 shrink-0" fill="currentColor" />
                <span className="text-xs font-bold text-themed flex-1">Documentazione</span>
                <span className="text-[10px] font-mono text-faint">{sel.attachments?.length || 0}</span>
              </button>

              <DocsLeftTree
                attachments={sel.attachments || []}
                fieldMediaCount={fieldMedia.length}
                detailTab={detailTab}
                docsFolder={docsFolder}
                docsTypeFilter={docsTypeFilter}
                onSelectFolder={handleDocsFolder}
                onSelectFilter={handleDocsFilter}
              />
            </div>
          </div>

          {/* ═══ RIGHT: TABS ═══ */}
          <div className="col-span-9 flex flex-col overflow-hidden">

            {/* Title block */}
            <div className="shrink-0 min-w-0" style={{ padding: '14px 20px 8px' }}>
              <h1 className="text-xl font-bold text-themed truncate">{sel.name}</h1>
              <p className="text-xs text-faint mt-0.5! truncate">
                {[sel.manufacturer, sel.model].filter(Boolean).join(' ')}
                {sel.serial_number && <> · Serial <span className="text-secondary font-medium">{sel.serial_number}</span></>}
                {sel.year && <> · Year <span className="text-secondary font-medium">{sel.year}</span></>}
              </p>
            </div>

            {/* Tab Bar */}
            <div className="flex border-b border-token shrink-0">
              <button onClick={() => setDetailTab('overview')} style={{ padding: '11px 8px' }}
                className={`flex-1 flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-all ${detailTab === 'overview' ? 'text-violet-400 border-b-2 border-violet-400 bg-violet-400/5' : 'text-faint hover:text-secondary'}`}>
                <LayoutDashboard size={16} /> Panoramica
              </button>
              <button onClick={() => setDetailTab('plans')} style={{ padding: '11px 8px' }}
                className={`flex-1 flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-all ${detailTab === 'plans' ? 'text-violet-400 border-b-2 border-violet-400 bg-violet-400/5' : 'text-faint hover:text-secondary'}`}>
                <Shield size={16} /> Manutenzione
                {plans.length > 0 && <span className="text-xs bg-surface-2 rounded-full px-2! py-0.5!">{plans.length}</span>}
              </button>
              <button onClick={() => setDetailTab('logs')} style={{ padding: '11px 8px' }}
                className={`flex-1 flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-all ${detailTab === 'logs' ? 'text-emerald-400 border-b-2 border-emerald-400 bg-emerald-400/5' : 'text-faint hover:text-secondary'}`}>
                <Wrench size={16} /> Interventi
                {logs.length > 0 && <span className="text-xs bg-surface-2 rounded-full px-2! py-0.5!">{logs.length}</span>}
              </button>
              <button onClick={() => setDetailTab('components')} style={{ padding: '11px 8px' }}
                className={`flex-1 flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-all ${detailTab === 'components' ? 'text-cyan-400 border-b-2 border-cyan-400 bg-cyan-400/5' : 'text-faint hover:text-secondary'}`}>
                <Package size={16} /> Componenti
                {components.length > 0 && <span className="text-xs bg-surface-2 rounded-full px-2! py-0.5!">{components.length}</span>}
              </button>
              <button onClick={() => setDetailTab('docs')} style={{ padding: '11px 8px' }}
                className={`flex-1 flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-all ${detailTab === 'docs' ? 'text-amber-400 border-b-2 border-amber-400 bg-amber-400/5' : 'text-faint hover:text-secondary'}`}>
                <FolderOpen size={16} /> Documentazione
                {(sel.attachments?.length > 0) && <span className="text-xs bg-surface-2 rounded-full px-2! py-0.5!">{sel.attachments.length}</span>}
              </button>
              <button onClick={() => setDetailTab('reports')} style={{ padding: '11px 8px' }}
                className={`flex-1 flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-all ${detailTab === 'reports' ? 'text-red-400 border-b-2 border-red-400 bg-red-400/5' : 'text-faint hover:text-secondary'}`}>
                <ClipboardList size={16} /> Segnalazioni
                {activeReports.length > 0 && (
                  <span className={`text-xs rounded-full px-2! py-0.5! font-bold ${criticalReports.length > 0 ? 'bg-red-500/15 text-red-400' : 'bg-amber-500/15 text-amber-400'}`}>
                    {activeReports.length}
                  </span>
                )}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto" style={{ padding: 18 }}>

              {/* ═══ OVERVIEW TAB ═══ */}
              {detailTab === 'overview' && (
                <OverviewTab
                  sel={sel}
                  assessment={assessment}
                  assessmentLoading={assessmentLoading}
                  activeReports={activeReports}
                  criticalReports={criticalReports}
                  machineReports={machineReports}
                  plans={plans}
                  logs={logs}
                  nextMaintenance={nextMaintenance}
                  components={components}
                  onOpenReport={onOpenReport}
                  onOpenPlanForm={onOpenPlanForm}
                  onOpenLogForm={onOpenLogForm}
                  setDetailTab={setDetailTab}
                />
              )}

              {/* ═══ PLANS TAB ═══ */}
              {detailTab === 'plans' && (
                <div className="space-y-4!">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-muted">{plans.length} piani</p>
                    <div className="flex gap-2">
                      <label className="flex items-center gap-1.5 px-3! py-2! bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-400 rounded-xl text-sm font-medium cursor-pointer transition-all">
                        <Upload size={14} /> CSV
                        <input type="file" accept=".csv,.txt" className="hidden" onChange={onHandleCSVFile} />
                      </label>
                      <button onClick={() => onOpenPlanForm()} className="flex items-center gap-1.5 px-3! py-2! bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-sm font-bold transition-all"><Plus size={14} /> Nuovo Piano</button>
                    </div>
                  </div>

                  {plans.length === 0 ? (
                    <div className="text-center py-16!"><Shield size={48} className="mx-auto! text-faint opacity-15 mb-3!" /><p className="text-sm text-faint">Nessun piano configurato</p><p className="text-xs text-faint mt-1!">Crea un piano o importa da CSV</p></div>
                  ) : (
                    <div className="space-y-3!">
                      {plans.map(plan => {
                        const light = getTrafficLight(plan, planLastLogs[plan.id])
                        return (
                          <div key={plan.id} className="bg-surface-2 rounded-xl p-4!">
                            <div className="flex items-center gap-3">
                              <div className="w-4 h-4 rounded-full shrink-0" style={{ background: light.color, boxShadow: `0 0 8px ${light.color}40` }} />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-bold text-white">{plan.name}</p>
                                <p className="text-xs text-faint mt-0.5!">Ogni {plan.frequency_days}g · {plan.assigned_to_name || 'Non assegnato'}</p>
                              </div>
                              <span className="text-xs font-bold px-2.5! py-1! rounded-lg shrink-0" style={{ background: light.color + '18', color: light.color }}>{light.label}</span>
                              <div className="flex gap-1 shrink-0">
                                <button onClick={() => onOpenLogForm(plan.id)} className="p-1.5! rounded-lg hover:bg-emerald-500/20 text-faint hover:text-emerald-400" title="Registra intervento"><Play size={14} /></button>
                                <button onClick={() => onOpenPlanForm(plan)} className="p-1.5! rounded-lg hover:bg-white/10 text-faint hover:text-white"><Edit size={13} /></button>
                                <button onClick={() => onDeletePlan(plan.id)} className="p-1.5! rounded-lg hover:bg-red-500/20 text-faint hover:text-red-400"><Trash2 size={13} /></button>
                              </div>
                            </div>
                            {plan.instructions && <p className="text-xs text-muted mt-2! pl-7! leading-relaxed">{plan.instructions}</p>}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* ═══ LOGS TAB ═══ */}
              {detailTab === 'logs' && (
                <div className="space-y-4!">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-muted">{logs.length} interventi</p>
                    <button onClick={() => onOpenLogForm()} className="flex items-center gap-1.5 px-3! py-2! bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-sm font-bold transition-all"><Plus size={14} /> Registra</button>
                  </div>
                  {logs.length === 0 ? (
                    <div className="text-center py-16!"><Wrench size={48} className="mx-auto! text-faint opacity-15 mb-3!" /><p className="text-sm text-faint">Nessun intervento</p></div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {logs.map(log => (
                        <div key={log.id}
                          onClick={onOpenLog ? () => onOpenLog(log) : undefined}
                          title={onOpenLog ? 'Apri: cosa è stato fatto, note, cronologia' : undefined}
                          className={`flex items-start gap-3 p-4! bg-surface-2 rounded-xl group ${onOpenLog ? 'cursor-pointer hover:bg-white/[0.04] transition-colors' : ''}`}>
                          <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${log.type === 'programmata' ? 'bg-violet-500/15' : 'bg-amber-500/15'}`}>
                            {log.type === 'programmata' ? <Shield size={14} className="text-violet-400" /> : <Wrench size={14} className="text-amber-400" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-bold text-white">{log.title}</p>
                              <span className={`text-[10px] font-bold px-1.5! py-0.5! rounded ${log.type === 'programmata' ? 'bg-violet-500/15 text-violet-400' : 'bg-amber-500/15 text-amber-400'}`}>
                                {log.type === 'programmata' ? 'Programmata' : 'Straordinaria'}
                              </span>
                            </div>
                            {log.description && <p className="text-xs text-muted mt-1!">{log.description}</p>}
                            <div className="flex items-center gap-3 mt-1.5! text-xs text-faint flex-wrap">
                              <span>{log.performed_by_name || '—'}</span>
                              <span>{timeAgo(log.performed_at)}</span>
                              {log.duration_minutes && <span>⏱ {log.duration_minutes} min</span>}
                              {log.parts_replaced && <span>🔩 {log.parts_replaced}</span>}
                              {getLogRecord(log).notes.length > 0 && <span>📝 {getLogRecord(log).notes.length} dopo</span>}
                            </div>
                            <LogAttachmentsList log={log} style={{ marginTop: 8 }} />
                          </div>
                          <div className="flex items-center gap-1 shrink-0 opacity-60 group-hover:opacity-100 transition-opacity">
                            {onEditLog && (
                              <button
                                onClick={(e) => { e.stopPropagation(); onEditLog(log) }}
                                title="Modifica intervento"
                                className="p-1.5! rounded-lg hover:bg-violet-500/15 text-faint hover:text-violet-400 transition-colors"
                              >
                                <Edit size={14} />
                              </button>
                            )}
                            {onDeleteLog && (
                              <button
                                onClick={(e) => { e.stopPropagation(); onDeleteLog(log.id) }}
                                title="Elimina intervento"
                                className="p-1.5! rounded-lg hover:bg-red-500/15 text-faint hover:text-red-400 transition-colors"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ═══ COMPONENTS TAB ═══ */}
              {detailTab === 'components' && (
                <MachineComponentsTab
                  machine={sel}
                  components={components}
                  reports={machineReports}
                  uploading={componentUploading}
                  onOpenComponentForm={onOpenComponentForm}
                  onDeleteComponent={onDeleteComponent}
                  onUploadComponentFile={onUploadComponentFile}
                  onSetAttachmentComponent={onSetAttachmentComponent}
                  onRemoveAttachment={onRemoveAttachment}
                  onOpenReport={onOpenReport}
                />
              )}

              {/* ═══ DOCUMENTATION TAB ═══ */}
              {detailTab === 'docs' && (
                <MachineDocumentationTab
                  sel={sel}
                  onUpload={onUploadToMachine}
                  onUploadFiles={onUploadFilesToMachine}
                  uploadProgress={uploadProgress}
                  onRemoveAttachment={onRemoveAttachment}
                  onToggleFavorite={onToggleFavoriteAttachment}
                  onSetCategory={onSetAttachmentCategory}
                  onRename={onRenameAttachment}
                  onSaveField={onSaveField}
                  mediaItems={mediaItems}
                  mediaLoading={mediaLoading}
                  onToggleMedia={onToggleMachineMedia}
                  onOpenAssistant={onOpenAssistant}
                  reindexing={reindexing}
                  currentFolder={docsFolder}
                  onChangeFolder={setDocsFolder}
                  typeFilter={docsTypeFilter}
                  onChangeTypeFilter={setDocsTypeFilter}
                  components={components}
                  onSetAttachmentComponent={onSetAttachmentComponent}
                />
              )}

              {/* ═══ REPORTS TAB ═══ */}
              {detailTab === 'reports' && (
                <div className="space-y-4! animate-fade-in">
                  {/* Filter bar */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {[
                      { key: 'all', label: 'Tutte', count: machineReports.length, color: 'text-themed' },
                      { key: 'aperta', label: 'Aperte', count: machineReports.filter(r => r.status === 'aperta').length, color: 'text-amber-400' },
                      { key: 'assegnata', label: 'Assegnate', count: machineReports.filter(r => r.status === 'assegnata').length, color: 'text-violet-400' },
                      { key: 'in_lavorazione', label: 'In Lavorazione', count: machineReports.filter(r => r.status === 'in_lavorazione').length, color: 'text-purple-400' },
                      { key: 'risolta', label: 'Risolte', count: machineReports.filter(r => r.status === 'risolta').length, color: 'text-emerald-400' },
                    ].map(f => (
                      <button key={f.key} onClick={() => setReportFilter(f.key)}
                        className={`flex items-center gap-1.5 px-3! py-1.5! rounded-lg text-xs font-medium transition-all ${reportFilter === f.key ? 'bg-surface-3 ' + f.color + ' ring-1 ring-current/20' : 'bg-surface-2 text-faint hover:text-secondary'}`}>
                        {f.label}
                        {f.count > 0 && <span className="text-[10px] font-bold opacity-70">{f.count}</span>}
                      </button>
                    ))}
                    {machineReports.some(r => isTerminalStatus(r.status)) && (
                      <button onClick={() => navigate('archive', { archiveMachine: sel.name })}
                        className="flex items-center gap-1.5 rounded-lg text-xs font-semibold hover:bg-white/5 transition-all"
                        style={{ marginLeft: 'auto', color: 'var(--color-primary)', padding: '6px 10px' }}
                        title="Tutte le segnalazioni concluse di questa macchina, con causa e azione">
                        <Archive size={13} /> Archivio interventi
                      </button>
                    )}
                  </div>

                  {/* Reports list */}
                  {filteredReports.length === 0 ? (
                    <div className="text-center py-16!">
                      <ClipboardList size={48} className="mx-auto! text-faint opacity-15 mb-3!" />
                      <p className="text-sm text-faint">
                        {machineReports.length === 0 ? 'Nessuna segnalazione' : 'Nessuna segnalazione con questo filtro'}
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {filteredReports.map(r => {
                        const s = STATUS[r.status] || STATUS.aperta
                        const sv = SEVERITY[r.severity] || SEVERITY.media
                        const isCritical = r.severity === 'critica'
                        const isActive = isReportOpen(r)
                        return (
                          <div key={r.id} onClick={() => onOpenReport?.(r)}
                            className={`flex items-center gap-3 p-3.5! bg-surface-2 rounded-xl transition-all cursor-pointer hover:bg-surface-3 group ${isCritical && isActive ? 'ring-1 ring-red-500/30 hover:ring-red-500/50' : ''}`}>
                            {/* Severity bar */}
                            <div className="w-1 self-stretch rounded-full shrink-0" style={{ background: sv.color }} />
                            {/* Content */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-0.5!">
                                <p className="text-sm text-themed font-medium truncate">{r.title}</p>
                                {r.component_name && (
                                  <ComponentPill name={r.component_name} size="xs" className="shrink-0" />
                                )}
                              </div>
                              {/* Su una conclusa conta come è stata risolta, non come era stata descritta */}
                              {isTerminalStatus(r.status) ? (
                                <ResolutionLine report={r} />
                              ) : r.description && (
                                <p className="text-[11px] text-faint line-clamp-2 leading-relaxed">{r.description}</p>
                              )}
                              <p className="text-[10px] text-faint mt-1!">{r.created_by_name} · {timeAgo(r.created_at)}</p>
                            </div>
                            {/* Badges + Arrow */}
                            <div className="flex items-center gap-2 shrink-0">
                              <Badge {...s} />
                              <Badge {...sv} />
                              <ChevronRight size={14} className="text-faint opacity-0 group-hover:opacity-100 transition-opacity" />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
