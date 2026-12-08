/**
 * TechnicianToday — il tab «Oggi», prima schermata del tecnico.
 *
 * Una lista sola nel tempo (lib/technicianToday.js): in corso, nuove
 * segnalazioni, in ritardo, oggi, prossimi 7 giorni. Le segnalazioni, le
 * scadenze delle manutenzioni e gli interventi pianificati stanno insieme,
 * ognuno col suo tasto: Prendo in carico, Inizia, Registra, Avvia.
 *
 * «I miei» = assegnato a me, supervisionato o con me tra i partecipanti,
 * più ciò che non è di nessuno (un ticket da assegnare, un piano senza
 * assegnatario). «Tutto il reparto» aggiunge quello dei colleghi.
 *
 * Si ricarica da sola ogni volta che si torna al tab (il layout la monta di
 * nuovo uscendo da un ticket) e col pull-to-refresh.
 *
 * Spaziature inline: il reset in styles/index.css annulla p-*, m-*,
 * space-y-* (vedi Debito tecnico in CLAUDE.md).
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, ShieldCheck, Wrench, CheckCircle, Play, X, ChevronRight, Calendar, MessageCircle,
} from 'lucide-react'
import { db } from '../../lib/supabase'
import { SkeletonDashboard, Modal } from '../../components/ui'
import PullToRefreshIndicator from '../../components/ui/PullToRefreshIndicator'
import LogAttachmentsPicker from '../../components/machines/LogAttachmentsPicker'
import { usePullToRefresh } from '../../hooks/usePullToRefresh'
import { useInterventionMutations } from '../../hooks/useInterventionMutations'
import { useToast } from '../../hooks/useToast'
import { useHaptic } from '../../hooks/useHaptic'
import { hasPdfMedia } from '../../lib/logMedia'
import { STATUS } from '../../lib/constants'
import {
  buildAgenda, groupAgenda, agendaCounts, sectionMeta, startOfDay, longDay,
  LATE_INTERVENTIONS_LOOKBACK_DAYS,
} from '../../lib/technicianToday'

const DAY_MS = 24 * 60 * 60 * 1000
const SCOPE_KEY = 'manutech_today_scope'

const KIND = {
  ticket: { label: 'Segnalazione', plural: 'segnalazioni', icon: AlertTriangle, color: 'var(--color-primary)', bg: 'var(--color-primary-glow)' },
  maint: { label: 'Manutenzione', plural: 'manutenzioni', icon: ShieldCheck, color: 'var(--color-accent)', bg: 'var(--color-accent-glow)' },
  int: { label: 'Intervento', plural: 'interventi', icon: Wrench, color: 'var(--color-success)', bg: 'var(--color-success-glow)' },
}

const TONE = {
  red: { color: 'var(--color-danger)', bg: 'var(--color-danger-glow)' },
  amber: { color: 'var(--color-warning)', bg: 'var(--color-warning-glow)' },
  cyan: { color: 'var(--color-accent)', bg: 'var(--color-accent-glow)' },
  gray: { color: 'var(--color-text-secondary)', bg: 'var(--color-surface-3)' },
}

const ACTION_LABEL = {
  take: 'Prendo in carico',
  start: 'Inizia',
  log: 'Registra',
  complete: 'Completa',
  open: 'Apri',
}

function greeting(now = new Date()) {
  const h = now.getHours()
  if (h < 13) return 'Buongiorno'
  if (h < 18) return 'Buon pomeriggio'
  return 'Buonasera'
}

// ── Una voce dell'agenda ──
function AgendaCard({ item, unread, busy, onOpen, onAction }) {
  const kind = KIND[item.kind]
  const tone = TONE[item.tone] || TONE.gray
  const Icon = kind.icon
  const canOpen = item.kind === 'ticket' || !!item.reportId
  // Su un intervento «Inizia» si legge «Avvia», come nel calendario
  const actionLabel = item.kind === 'int' && item.action === 'start'
    ? 'Avvia'
    : item.action === 'open' && item.kind === 'int' ? 'Apri ticket' : ACTION_LABEL[item.action]

  const body = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: kind.color }}>
          {kind.label}
        </span>
        <span style={{
          marginLeft: 'auto', fontSize: 12, fontWeight: 700, padding: '3px 8px', borderRadius: 8,
          whiteSpace: 'nowrap', color: tone.color, background: tone.bg,
        }}>
          {item.badge}
        </span>
      </div>
      <p style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.3, color: 'var(--color-text)' }}>{item.title}</p>
      <p style={{ fontSize: 13, lineHeight: 1.35, color: 'var(--color-text-secondary)' }}>
        {[item.machine, item.meta].filter(Boolean).join(' · ')}
      </p>
      {unread > 0 && (
        <span style={{
          alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 4,
          fontSize: 12, fontWeight: 600, padding: '3px 8px', borderRadius: 8,
          color: 'var(--color-primary)', background: 'var(--color-primary-glow)',
        }}>
          <MessageCircle size={12} /> {unread} {unread === 1 ? 'messaggio nuovo' : 'messaggi nuovi'}
        </span>
      )}
    </>
  )

  return (
    <article style={{
      display: 'flex', gap: 12, padding: 14, borderRadius: 16,
      background: 'var(--color-card)', border: '1px solid var(--color-border)',
    }}>
      <div aria-hidden="true" style={{
        width: 40, height: 40, borderRadius: 12, flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: kind.bg, color: kind.color,
      }}>
        <Icon size={20} />
      </div>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {canOpen ? (
          <button onClick={onOpen} className="press-scale" aria-label={`Apri: ${item.title}`}
            style={{ all: 'unset', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {body}
          </button>
        ) : body}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
          <p style={{ flex: 1, minWidth: 0, fontSize: 12, color: 'var(--color-text-secondary)' }}>{item.who}</p>
          {item.action && (
            <button onClick={onAction} disabled={busy} className="press-scale"
              style={{
                minHeight: 44, padding: '0 14px', borderRadius: 12, flexShrink: 0,
                fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer',
                display: 'flex', alignItems: 'center', gap: 6,
                border: item.action === 'open' ? '1px solid var(--color-border)' : 'none',
                background: item.action === 'open' ? 'var(--color-surface-2)'
                  : item.action === 'log' || item.action === 'complete' ? '#15803d' : 'var(--color-primary)',
                color: item.action === 'open' ? 'var(--color-text)' : '#fff',
                opacity: busy ? 0.6 : 1,
              }}>
              {busy
                ? <span style={{ width: 16, height: 16, border: '2px solid rgba(255,255,255,0.35)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
                : item.action === 'log' || item.action === 'complete' ? <CheckCircle size={16} />
                  : item.action === 'open' ? <ChevronRight size={16} /> : <Play size={16} />}
              {actionLabel}
            </button>
          )}
        </div>
      </div>
    </article>
  )
}

export default function TechnicianToday({ user, unreadByReport = {}, onOpenReport, onOpenReportById, onOpenCalendar, onCountsChange }) {
  const toast = useToast()
  const haptic = useHaptic()
  const mutations = useInterventionMutations()

  const [data, setData] = useState(null)
  const [partial, setPartial] = useState(false)
  const [busyKey, setBusyKey] = useState(null)
  const [scope, setScope] = useState(() => {
    try { return localStorage.getItem(SCOPE_KEY) === 'all' ? 'all' : 'mine' } catch { return 'mine' }
  })
  const [typeFilter, setTypeFilter] = useState(null) // null | 'ticket' | 'maint' | 'int'

  // Foglio «Registra manutenzione»
  const [logPlan, setLogPlan] = useState(null)
  const [logNote, setLogNote] = useState('')
  const [logDuration, setLogDuration] = useState('')
  const [logFiles, setLogFiles] = useState([])
  const [attaching, setAttaching] = useState(false)
  const [savingLog, setSavingLog] = useState(false)

  useEffect(() => {
    try { localStorage.setItem(SCOPE_KEY, scope) } catch { /* storage non disponibile */ }
  }, [scope])

  const load = useCallback(async () => {
    const now = new Date()
    const today0 = startOfDay(now).getTime()
    let failed = false
    const soft = (fallback, label) => (e) => {
      failed = true
      console.warn(`[TechnicianToday] ${label} failed:`, e?.message)
      return fallback
    }
    // 5 letture in parallelo al posto del giro macchina→piano→ultimo log
    // della vecchia Home (una query per piano).
    const [reports, plans, lastLogs, interventions, participantIds] = await Promise.all([
      db.getReports().catch(soft([], 'getReports')),
      db.getAllMaintenancePlansWithMachine().catch(soft([], 'plans')),
      db.getLastLogPerPlan().catch(soft({}, 'lastLogs')),
      db.getInterventionsCalendar({
        rangeStart: new Date(today0 - LATE_INTERVENTIONS_LOOKBACK_DAYS * DAY_MS),
        rangeEnd: new Date(today0 + 8 * DAY_MS),
        scope: 'all',
      }).catch(soft([], 'interventions')),
      db.getInterventionIdsForParticipantUser(user?.id).catch(soft([], 'participants')),
    ])
    setPartial(failed)
    setData({ reports, plans, lastLogs, interventions, participantIds: new Set(participantIds), loadedAt: now })
  }, [user?.id])

  useEffect(() => { load() }, [load])

  const { pullRef, refreshing, pullDistance, pullProgress, activated } = usePullToRefresh(load)

  const allItems = useMemo(() => (data
    ? buildAgenda({ ...data, userId: user?.id, now: data.loadedAt })
    : []), [data, user?.id])
  const scoped = useMemo(() => allItems.filter(i => scope === 'all' || i.mine), [allItems, scope])
  const counts = useMemo(() => agendaCounts(scoped), [scoped])
  const myCounts = useMemo(() => agendaCounts(allItems.filter(i => i.mine)), [allItems])
  const sections = useMemo(
    () => groupAgenda(typeFilter ? scoped.filter(i => i.kind === typeFilter) : scoped),
    [scoped, typeFilter],
  )

  // Il badge del tab conta i ritardi miei, qualunque filtro sia acceso
  useEffect(() => {
    if (data) onCountsChange?.(myCounts)
  }, [data, myCounts, onCountsChange])

  // ── Azioni ──
  const runBusy = async (key, fn) => {
    setBusyKey(key)
    try { await fn() } finally { setBusyKey(null) }
  }

  // Stessa presa in carico del dettaglio ticket (ReportDetail.handleTakeOver):
  // il ticket passa in lavorazione e diventa mio; chi l'ha creato lo sa.
  const takeTicket = (item) => runBusy(item.key, async () => {
    const r = item.ref
    haptic.medium()
    try {
      await db.updateReport(r.id, { status: 'in_lavorazione', assigned_to: user.id, assigned_to_name: user.name })
      db.addActivity(r.id, {
        type: 'status_change', from_status: r.status, to_status: 'in_lavorazione',
        user_id: user.id, user_name: user.name,
      }).catch(e => console.warn('Side effect failed:', e.message))
      const label = STATUS.in_lavorazione?.label || 'In lavorazione'
      for (const targetId of new Set([r.created_by, r.assigned_to].filter(id => id && id !== user.id))) {
        db.addNotification({
          type: 'status_change',
          title: `Stato aggiornato: ${r.title}`,
          body: `${user.name} ha cambiato lo stato a "${label}"`,
          report_id: r.id, from_user: user.id, target_user: targetId,
        }).catch(e => console.warn('Side effect failed:', e.message))
      }
      haptic.success?.()
      toast.success(item.action === 'take' ? 'Hai preso in carico la segnalazione' : 'Lavoro avviato')
      await load()
    } catch (e) {
      toast.error('Errore: ' + (e?.message || 'riprova'))
    }
  })

  const startIntervention = (item) => runBusy(item.key, async () => {
    try { await mutations.start(item.ref.id); await load() } catch { /* toast dall'hook */ }
  })

  const completeIntervention = (item) => {
    if (!confirm(`Segnare «${item.title}» come completato?`)) return
    runBusy(item.key, async () => {
      try { await mutations.complete(item.ref.id); await load() } catch { /* toast dall'hook */ }
    })
  }

  const openItem = (item) => {
    if (item.kind === 'ticket') onOpenReport?.(item.ref)
    else if (item.reportId) onOpenReportById?.(item.reportId)
  }

  const openLog = (item) => {
    haptic.medium()
    setLogNote(''); setLogDuration(''); setLogFiles([])
    setLogPlan(item.ref)
  }

  const handleAction = (item) => {
    switch (item.action) {
      case 'take':
      case 'start':
        if (item.kind === 'int') return startIntervention(item)
        return takeTicket(item)
      case 'log': return openLog(item)
      case 'complete': return completeIntervention(item)
      case 'open': return openItem(item)
      default: return undefined
    }
  }

  // Stessa registrazione del tasto «Fatto — Registra» nella scheda macchina
  const saveLog = async () => {
    if (!logPlan || savingLog) return
    setSavingLog(true)
    try {
      await db.createMaintenanceLog({
        machine_id: logPlan.machine_id, plan_id: logPlan.id, type: 'programmata',
        component_id: logPlan.component_id || null,
        title: logPlan.name, description: logNote.trim() || null,
        performed_by: user?.id, performed_by_name: user?.name,
        duration_minutes: logDuration ? parseInt(logDuration, 10) : null,
        media: logFiles,
        performed_at: new Date().toISOString(), org_id: user?.org_id,
      })
      // Un piano preso in carico dalla vecchia Home torna "da eseguire"
      if (logPlan.current_status === 'in_corso') {
        db.resetMaintenancePlan(logPlan.id).catch(e => console.warn('Side effect failed:', e.message))
      }
      if (hasPdfMedia(logFiles)) {
        db.queueMachineReindex(logPlan.machine_id)
          .catch(e => console.warn('[TechnicianToday] reindex post-log failed:', e?.message))
      }
      db.addNotification({
        type: 'maintenance_completed', title: 'Manutenzione registrata',
        body: `${user?.name} ha completato "${logPlan.name}"${logPlan.machine?.name ? ` su ${logPlan.machine.name}` : ''}`,
        report_id: null, from_user: user?.id, target_user: null,
      }).catch(e => console.warn('Side effect failed:', e.message))
      haptic.success?.()
      toast.success('Manutenzione registrata!')
      setLogPlan(null)
      await load()
    } catch (e) {
      toast.error('Errore: ' + (e?.message || 'riprova'))
    }
    setSavingLog(false)
  }

  if (!data) return <SkeletonDashboard />

  const firstName = user?.name?.split(' ')[0] || ''
  const tiles = [
    {
      type: 'ticket', label: 'Segnalazioni', value: counts.ticketsNew,
      sub: counts.ticketsCritical > 0 ? `${counts.ticketsCritical} critic${counts.ticketsCritical === 1 ? 'a' : 'he'}` : 'nuove',
    },
    {
      type: 'maint', label: 'Manutenzioni', value: counts.maintLate,
      sub: `scadute · ${counts.maintSoon} entro 7 g`,
    },
    {
      type: 'int', label: 'Interventi', value: counts.intToday,
      sub: `oggi · ${counts.intLate} in ritardo`,
    },
  ]

  return (
    <div ref={pullRef} style={{ padding: '16px 16px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <PullToRefreshIndicator pullDistance={pullDistance} pullProgress={pullProgress} refreshing={refreshing} activated={activated} />

      {/* Saluto + giorno */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <p style={{ fontSize: 13, fontWeight: 500, color: 'var(--color-text-secondary)', textTransform: 'capitalize' }}>
          {longDay(data.loadedAt)}
        </p>
        <h1 style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.01em', color: 'var(--color-text)' }}>
          {greeting()}{firstName ? `, ${firstName}` : ''}
        </h1>
      </div>

      {/* I miei / Tutto il reparto */}
      <div role="group" aria-label="Cosa mostrare" style={{
        display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 4, padding: 4,
        borderRadius: 14, background: 'var(--color-surface-2)', border: '1px solid var(--color-border)',
      }}>
        {[{ id: 'mine', label: 'I miei' }, { id: 'all', label: 'Tutto il reparto' }].map(opt => {
          const active = scope === opt.id
          return (
            <button key={opt.id} onClick={() => { haptic.light(); setScope(opt.id) }} aria-pressed={active}
              className="press-scale"
              style={{
                height: 40, borderRadius: 10, border: 'none', cursor: 'pointer',
                fontSize: 14, fontWeight: 600,
                background: active ? 'var(--color-primary)' : 'transparent',
                color: active ? '#fff' : 'var(--color-text-secondary)',
              }}>
              {opt.label}
            </button>
          )
        })}
      </div>

      {/* Contatori: toccandoli la lista mostra solo quel tipo */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        {tiles.map(t => {
          const active = typeFilter === t.type
          return (
            <button key={t.type} aria-pressed={active}
              onClick={() => { haptic.light(); setTypeFilter(active ? null : t.type) }}
              className="press-scale"
              style={{
                textAlign: 'left', cursor: 'pointer', padding: '12px 10px', borderRadius: 16,
                display: 'flex', flexDirection: 'column', gap: 4,
                background: 'var(--color-card)',
                border: `${active ? 2 : 1}px solid ${active ? 'var(--color-primary)' : 'var(--color-border)'}`,
              }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: KIND[t.type].color }}>{t.label}</span>
              <span style={{ fontSize: 26, fontWeight: 700, lineHeight: 1, fontFamily: "'JetBrains Mono', monospace", color: 'var(--color-text)' }}>
                {t.value}
              </span>
              <span style={{ fontSize: 12, lineHeight: 1.3, color: 'var(--color-text-secondary)' }}>{t.sub}</span>
            </button>
          )
        })}
      </div>

      {typeFilter && (
        <button onClick={() => setTypeFilter(null)} className="press-scale"
          style={{
            alignSelf: 'flex-start', minHeight: 36, padding: '0 14px', borderRadius: 10, cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600,
            border: '1px solid var(--color-primary)', background: 'var(--color-primary-glow)', color: 'var(--color-primary)',
          }}>
          Solo {KIND[typeFilter].plural} <X size={14} />
        </button>
      )}

      {partial && (
        <p role="status" style={{
          fontSize: 13, padding: '10px 12px', borderRadius: 12,
          color: 'var(--color-warning)', background: 'var(--color-warning-glow)',
        }}>
          Alcuni dati non sono arrivati: tira giù per riprovare.
        </p>
      )}

      {/* Le sezioni */}
      {sections.map(sec => {
        const meta = sectionMeta(sec.key, data.loadedAt)
        return (
          <section key={sec.key} aria-label={meta.title} style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 8 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <h2 style={{ fontSize: 19, fontWeight: 700, color: meta.danger ? 'var(--color-danger)' : 'var(--color-text)' }}>
                {meta.title}
              </h2>
              <span style={{ fontSize: 13, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace", color: meta.danger ? 'var(--color-danger)' : 'var(--color-text-secondary)' }}>
                {sec.items.length}
              </span>
              <span style={{ marginLeft: 'auto', fontSize: 13, color: 'var(--color-text-secondary)' }}>{meta.sub}</span>
            </div>
            {sec.items.map(item => (
              <AgendaCard
                key={item.key}
                item={item}
                unread={item.reportId ? (unreadByReport[item.reportId] || 0) : 0}
                busy={busyKey === item.key}
                onOpen={() => openItem(item)}
                onAction={() => handleAction(item)}
              />
            ))}
          </section>
        )
      })}

      {sections.length === 0 && (
        <div style={{ textAlign: 'center', padding: '40px 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
          <CheckCircle size={40} style={{ color: 'var(--color-success)' }} />
          <p style={{ fontSize: 17, fontWeight: 700, color: 'var(--color-text)' }}>Tutto sotto controllo</p>
          <p style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>
            {typeFilter ? `Nessuna voce tra le ${KIND[typeFilter].plural}.` : 'Niente di nuovo, in ritardo o in arrivo nei prossimi 7 giorni.'}
          </p>
        </div>
      )}

      {onOpenCalendar && (
        <button onClick={onOpenCalendar} className="press-scale"
          style={{
            alignSelf: 'center', minHeight: 44, padding: '0 16px', borderRadius: 12, cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600,
            border: 'none', background: 'transparent', color: 'var(--color-primary)',
          }}>
          <Calendar size={16} /> Apri il calendario completo
        </button>
      )}

      {/* Foglio «Registra manutenzione» */}
      <Modal open={!!logPlan} onClose={() => setLogPlan(null)} title="Registra manutenzione">
        {logPlan && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <p style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-text)' }}>{logPlan.name}</p>
              <p style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                {[logPlan.machine?.name, logPlan.component?.name].filter(Boolean).join(' · ')}
              </p>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-muted)' }}>Note (opzionale)</span>
              <textarea value={logNote} onChange={e => setLogNote(e.target.value)} rows={2}
                placeholder="Es. Tutto regolare" className="w-full input-field rounded-2xl text-base resize-none"
                style={{ padding: '12px 16px' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-muted)' }}>Durata (minuti)</span>
              <input type="number" inputMode="numeric" value={logDuration} onChange={e => setLogDuration(e.target.value)}
                placeholder="30" className="w-full input-field rounded-2xl text-base" style={{ padding: '12px 16px' }} />
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-muted)' }}>Foto e documenti (opzionale)</span>
              <LogAttachmentsPicker mobile machineId={logPlan.machine_id} media={logFiles}
                onChange={setLogFiles} onBusyChange={setAttaching} />
            </div>
            <button onClick={saveLog} disabled={savingLog || attaching} className="press-scale"
              style={{
                height: 56, borderRadius: 16, border: 'none', cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                fontSize: 17, fontWeight: 700, color: '#fff', background: '#15803d',
                opacity: savingLog || attaching ? 0.6 : 1,
              }}>
              <CheckCircle size={20} /> {savingLog ? 'Registro…' : 'Fatto — Registra'}
            </button>
          </div>
        )}
      </Modal>
    </div>
  )
}
