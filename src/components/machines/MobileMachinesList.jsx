/**
 * MobileMachinesList — Trovare la macchina, con i guanti
 *
 * Dove l'org ha una planimetria, in cima c'è Elenco / Mappa: la mappa
 * impianto (components/plantMap) con un punto per macchina.
 *
 * v5.38 — Davanti alla macchina il modo più veloce è il suo QR: il tasto
 * «Inquadra il QR» sta in cima, a piena larghezza. Poi, in ordine:
 *   - le macchine aperte di recente da questo telefono (le stesse tre o
 *     quattro, tutti i giorni);
 *   - le aree a chip, con i colori della mappa;
 *   - una ricerca che guarda anche matricola, modello e costruttore,
 *     cioè quello che si legge sulla targa;
 *   - nell'elenco, prima le macchine con segnalazioni aperte.
 * Righe da 84px, testo da 18px, ricerca da 60px.
 */

import { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react'
import { db } from '../../lib/supabase'
import { isReportOpen } from '../../lib/constants'
import { hasPlantMap } from '../../lib/plantMap'
import { parseMachineQR } from '../../lib/machineLink'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../hooks/useToast'
import { useHaptic } from '../../hooks/useHaptic'
import { SkeletonReportsPage, EmptyState, Spinner } from '../ui'
import PullToRefreshIndicator from '../ui/PullToRefreshIndicator'
import { usePullToRefresh } from '../../hooks/usePullToRefresh'
import { Search, X, List, Map as MapIcon, QrCode, AlertTriangle, ChevronRight, History } from 'lucide-react'

const MobilePlantMap = lazy(() => import('../plantMap/MobilePlantMap'))
const QRScanner = lazy(() => import('../media/QRScanner'))

// Le ultime macchine aperte da questo telefono, per utente.
const RECENT_MAX = 4
const recentKey = (userId) => `manutech_recent_machines_${userId || 'anon'}`
function readRecent(userId) {
  try { return JSON.parse(localStorage.getItem(recentKey(userId)) || '[]').filter(Boolean) } catch { return [] }
}
function pushRecent(userId, id) {
  const next = [id, ...readRecent(userId).filter(x => x !== id)].slice(0, RECENT_MAX)
  try { localStorage.setItem(recentKey(userId), JSON.stringify(next)) } catch { /* pieno o privato */ }
  return next
}

const norm = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const MACHINE_STATUS = {
  operativa: { label: 'Operativa', color: 'var(--color-green)', bg: 'var(--color-green-bg)' },
  in_manutenzione: { label: 'In Manutenzione', color: 'var(--color-orange)', bg: 'var(--color-orange-bg)' },
  ferma: { label: 'Ferma', color: 'var(--color-red)', bg: 'var(--color-red-bg)' },
  dismessa: { label: 'Dismessa', color: 'var(--color-text-muted)', bg: 'var(--color-surface-3)' },
}

// Solo gli stati che dicono qualcosa: "attivo/operativa" è il normale,
// e una chip verde su ogni riga è rumore.
function MachineStatusChip({ status }) {
  const s = MACHINE_STATUS[status]
  if (!s || status === 'operativa') return null
  return (
    <span style={{
      fontSize: 12, padding: '3px 8px', borderRadius: 6, fontWeight: 500,
      color: s.color, background: s.bg, whiteSpace: 'nowrap',
    }}>
      {s.label}
    </span>
  )
}

function ViewSwitch({ view, onChange }) {
  return (
    <div role="tablist" aria-label="Vista macchine" style={{
      display: 'flex', padding: 3, borderRadius: 10, marginBottom: 12,
      background: 'var(--color-surface-2)', border: '1px solid var(--color-border)',
    }}>
      {[['list', 'Elenco', List], ['map', 'Mappa', MapIcon]].map(([v, label, Icon]) => (
        <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => onChange(v)} className="press-scale" style={{
          flex: 1, height: 34, border: 0, borderRadius: 8, cursor: 'pointer',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          fontSize: 14, fontWeight: view === v ? 600 : 500, fontFamily: 'inherit',
          background: view === v ? 'var(--color-card)' : 'transparent',
          color: view === v ? 'var(--color-text)' : 'var(--color-text-muted)',
          boxShadow: view === v ? 'var(--shadow-xs)' : 'none',
        }}>
          <Icon size={15} /> {label}
        </button>
      ))}
    </div>
  )
}

function MachineRow({ machine, area, openReports, onOpen }) {
  const detail = [area?.name || machine.department, machine.manufacturer, machine.model].filter(Boolean).join(' · ')
  const toReview = machine.created_by_name && !machine.reviewed_at
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full flex items-center gap-3 text-left active:bg-surface-2 transition-colors"
      style={{ minHeight: 84, padding: '12px 4px 12px 0', borderTop: '1px solid var(--color-border-subtle)' }}
    >
      <span className="shrink-0 self-stretch" style={{ width: 5, borderRadius: 3, background: area?.color || 'var(--color-surface-3)' }} />
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2">
          <span className="text-[18px] font-bold text-themed truncate">{machine.name}</span>
          <MachineStatusChip status={machine.status} />
        </span>
        {detail && (
          <span className="block text-[14px] text-secondary truncate" style={{ marginTop: 3 }}>{detail}</span>
        )}
        {(openReports > 0 || toReview) && (
          <span className="flex items-center gap-3" style={{ marginTop: 5 }}>
            {openReports > 0 && (
              <span className="flex items-center gap-1 text-[13px] font-semibold" style={{ color: 'var(--color-orange)' }}>
                <AlertTriangle size={14} /> {openReports} apert{openReports === 1 ? 'a' : 'e'}
              </span>
            )}
            {toReview && (
              <span className="font-mono text-[10.5px] uppercase tracking-wider" style={{ color: '#f59e0b' }}>nuova</span>
            )}
          </span>
        )}
      </span>
      <ChevronRight size={22} className="shrink-0 text-faint" />
    </button>
  )
}

export default function MobileMachinesList({ onSelectMachine, onOpenReport, view = 'list', onViewChange }) {
  const { user } = useAuth()
  const toast = useToast()
  const haptic = useHaptic()
  const withMap = hasPlantMap(user?.org_id) && Boolean(onViewChange)
  const [machines, setMachines] = useState([])
  const [reports, setReports] = useState([])
  const [areas, setAreas] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [areaFilter, setAreaFilter] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [recent, setRecent] = useState(() => readRecent(user?.id))

  const fetchAll = useCallback(async () => {
    const [m, r, a] = await Promise.all([db.getMachines(), db.getReports(), db.getAreas().catch(() => [])])
    setMachines(m)
    setReports(r)
    setAreas(a)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try { await fetchAll() } catch (e) {
      console.warn('[MobileMachinesList] load failed', e)
    }
    setLoading(false)
  }, [fetchAll])

  const handleRefresh = fetchAll

  const { pullRef, refreshing, pullDistance, pullProgress, activated } = usePullToRefresh(handleRefresh)

  useEffect(() => { load() }, [load])

  const areaById = useMemo(() => Object.fromEntries(areas.map(a => [a.id, a])), [areas])

  // Segnalazioni aperte per macchina: sull'id, e sul nome solo per le
  // segnalazioni vecchie che l'id non ce l'hanno.
  const openByMachine = useMemo(() => {
    const byId = {}
    const byName = {}
    for (const r of reports) {
      if (!isReportOpen(r)) continue
      if (r.machine_id) byId[r.machine_id] = (byId[r.machine_id] || 0) + 1
      else if (r.machine) byName[r.machine] = (byName[r.machine] || 0) + 1
    }
    return (m) => (byId[m.id] || 0) + (byName[m.name] || 0)
  }, [reports])

  const filtered = useMemo(() => {
    const q = norm(search.trim())
    const list = machines.filter(m => {
      if (areaFilter && m.area_id !== areaFilter) return false
      if (!q) return true
      return [m.name, m.department, m.manufacturer, m.model, m.serial_number, areaById[m.area_id]?.name]
        .some(v => norm(v).includes(q))
    })
    // Prima chi ha guasti aperti; a parità, l'ordine dell'ufficio.
    return list
      .map((m, i) => ({ m, i, open: openByMachine(m) }))
      .sort((a, b) => (b.open > 0) - (a.open > 0) || a.i - b.i)
  }, [machines, search, areaFilter, areaById, openByMachine])

  const areaCounts = useMemo(() => {
    const c = {}
    for (const m of machines) if (m.area_id) c[m.area_id] = (c[m.area_id] || 0) + 1
    return c
  }, [machines])
  const usedAreas = areas.filter(a => areaCounts[a.id])

  const recentMachines = recent.map(id => machines.find(m => m.id === id)).filter(Boolean)
  const showRecent = !search.trim() && !areaFilter && recentMachines.length > 0

  const openMachine = (m) => {
    setRecent(pushRecent(user?.id, m.id))
    onSelectMachine(m)
  }

  const handleScan = (data) => {
    setScanning(false)
    const parsed = parseMachineQR(data?.raw) || data
    const match = machines.find(m => m.id === parsed?.id) || machines.find(m => m.name === parsed?.name)
    if (match) { haptic.success(); openMachine(match) }
    else toast.error('QR non riconosciuto: non è una macchina di questo stabilimento')
  }

  // La mappa sta fuori dal contenitore del pull-to-refresh (trascinare la
  // planimetria verso il basso non deve ricaricare la pagina), e l'elenco
  // resta montato nascosto: il gesto si aggancia al nodo una volta sola.
  const mapOn = withMap && view === 'map'

  return (
    <>
    {mapOn && (
      <div style={{ padding: '0 12px' }}>
        <ViewSwitch view={view} onChange={onViewChange} />
        <Suspense fallback={<div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}><Spinner /></div>}>
          <MobilePlantMap onOpenMachine={onSelectMachine} onOpenReport={onOpenReport} />
        </Suspense>
      </div>
    )}
    <div ref={pullRef} style={{ padding: '0 16px 16px', display: mapOn ? 'none' : undefined }}>
      {withMap && <ViewSwitch view={view} onChange={onViewChange} />}
      <PullToRefreshIndicator pullDistance={pullDistance} pullProgress={pullProgress} refreshing={refreshing} activated={activated} />

      {/* Il QR della macchina: il modo più rapido, con i guanti */}
      <button
        type="button"
        onClick={() => { haptic.medium(); setScanning(true) }}
        className="w-full flex items-center justify-center gap-3 press-scale"
        style={{
          height: 68, borderRadius: 18, marginBottom: 12, fontSize: 18, fontWeight: 800, color: '#fff',
          background: 'var(--color-primary)', boxShadow: '0 6px 22px color-mix(in srgb, var(--color-primary) 35%, transparent)',
        }}
      >
        <QrCode size={26} /> Inquadra il QR
      </button>

      {/* Ricerca: nome, ma anche quello che si legge sulla targa */}
      <div className="relative" style={{ marginBottom: 12 }}>
        <Search size={20} style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
        <input
          type="search"
          placeholder="Nome, matricola, modello…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          enterKeyHint="search"
          style={{
            width: '100%', height: 60, background: 'var(--color-card)', border: '1px solid var(--color-border)',
            borderRadius: 16, padding: '0 64px 0 46px', fontSize: 18,
            color: 'var(--color-text)', outline: 'none',
          }}
        />
        {search && (
          <button onClick={() => setSearch('')} aria-label="Cancella ricerca" style={{
            position: 'absolute', right: 4, top: 4, width: 52, height: 52, borderRadius: 14,
            background: 'var(--color-surface-3)', display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)',
          }}>
            <X size={22} />
          </button>
        )}
      </div>

      {/* Aree, con i colori della mappa */}
      {usedAreas.length > 1 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar" style={{ marginBottom: 8, marginLeft: -16, marginRight: -16, padding: '0 16px' }}>
          {[{ id: null, name: 'Tutte', color: null, n: machines.length }, ...usedAreas.map(a => ({ ...a, n: areaCounts[a.id] }))].map(a => {
            const selected = areaFilter === a.id
            return (
              <button key={a.id || 'all'} type="button" aria-pressed={selected}
                onClick={() => { haptic.light(); setAreaFilter(selected ? null : a.id) }}
                className="shrink-0 flex items-center gap-2 press-scale"
                style={{
                  minHeight: 52, padding: '0 16px', borderRadius: 16, fontSize: 15, fontWeight: 700, whiteSpace: 'nowrap',
                  background: selected ? `color-mix(in srgb, ${a.color || 'var(--color-primary)'} 18%, transparent)` : 'var(--color-surface-2)',
                  border: `2px solid ${selected ? (a.color || 'var(--color-primary)') : 'transparent'}`,
                  color: selected ? 'var(--color-text)' : 'var(--color-text-secondary)',
                }}>
                {a.color && <span style={{ width: 12, height: 12, borderRadius: 4, background: a.color }} />}
                {a.name}
                <span className="font-mono text-[12px]" style={{ opacity: 0.7 }}>{a.n}</span>
              </button>
            )
          })}
        </div>
      )}

      {loading ? <SkeletonReportsPage /> : (
        <>
          {showRecent && (
            <>
              <p className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint" style={{ padding: '10px 0 6px' }}>
                <History size={12} /> Aperte di recente
              </p>
              {recentMachines.map(m => (
                <MachineRow key={`r-${m.id}`} machine={m} area={areaById[m.area_id]} openReports={openByMachine(m)} onOpen={() => openMachine(m)} />
              ))}
            </>
          )}

          {filtered.length === 0 ? (
            <EmptyState icon="⚙️" title="Nessun macchinario"
              subtitle={search || areaFilter
                ? 'Niente con questi filtri. Prova con la matricola o il costruttore.'
                : (user?.role === 'tecnico' || user?.role === 'admin' ? 'Aggiungine uno con il tasto +.' : "I macchinari vengono configurati dall'admin")} />
          ) : (
            <>
              <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint" style={{ padding: '14px 0 6px' }}>
                {filtered.length} macchin{filtered.length === 1 ? 'a' : 'e'}
                {areaFilter && areaById[areaFilter] ? ` · ${areaById[areaFilter].name}` : ''}
              </p>
              {filtered.map(({ m, open }) => (
                <MachineRow key={m.id} machine={m} area={areaById[m.area_id]} openReports={open} onOpen={() => openMachine(m)} />
              ))}
              <div style={{ borderTop: '1px solid var(--color-border-subtle)' }} />
            </>
          )}
        </>
      )}

      {scanning && (
        <Suspense fallback={null}>
          <QRScanner machines={machines} onScan={handleScan} onClose={() => setScanning(false)} />
        </Suspense>
      )}
    </div>
    </>
  )
}
