/**
 * RegistryReviewPanel — Quello che i tecnici hanno aggiunto dal campo
 *
 * Dalla v5.38 (migration 071) macchine e pezzi li creano anche i tecnici,
 * senza aspettare l'ufficio. La regola è "rivedi dopo, non prima": qui
 * l'admin vede cosa è arrivato, lo apre, corregge se serve, e lo segna
 * come rivisto. Finché la lista è vuota il riquadro non c'è.
 */

import { useEffect, useState } from 'react'
import { Check, Cog, Package, ChevronRight, Inbox } from 'lucide-react'
import { db } from '../../../lib/supabase'
import { timeAgo } from '../../../lib/constants'
import { useToast } from '../../../hooks/useToast'

const F_MONO = "'DM Mono', 'JetBrains Mono', ui-monospace, monospace"
const AMBER = '#f59e0b'

export default function RegistryReviewPanel({ machines, refreshKey, onOpenMachine }) {
  const toast = useToast()
  const [items, setItems] = useState({ machines: [], components: [] })
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    let alive = true
    db.getRegistryToReview()
      .then(r => { if (alive) setItems(r) })
      .catch(e => console.warn('[RegistryReviewPanel] caricamento fallito:', e?.message))
    return () => { alive = false }
  }, [refreshKey])

  const rows = [
    ...items.machines.map(m => ({ kind: 'machine', id: m.id, name: m.name, where: m.department, by: m.created_by_name, at: m.created_at, machineId: m.id })),
    ...items.components.map(c => ({ kind: 'component', id: c.id, name: c.name, where: c.machine?.name, by: c.created_by_name, at: c.created_at, machineId: c.machine_id })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at))

  if (rows.length === 0) return null

  const markReviewed = async (row) => {
    setBusy(row.id)
    try {
      await db.markReviewed(row.kind, row.id)
      setItems(prev => ({
        machines: prev.machines.filter(m => m.id !== row.id),
        components: prev.components.filter(c => c.id !== row.id),
      }))
      toast.success(`«${row.name}» rivisto`)
    } catch (e) {
      toast.error('Errore: ' + (e.message || 'riprova'))
    }
    setBusy(null)
  }

  const open = (row) => {
    const machine = machines.find(m => m.id === row.machineId)
    if (machine) onOpenMachine?.(machine, row.kind === 'component' ? 'components' : 'overview')
    else toast.info('Macchinario non trovato: ricarica la pagina')
  }

  return (
    <section className="border" style={{ borderRadius: 2, borderColor: `${AMBER}55`, background: `${AMBER}0d`, marginBottom: 24 }}>
      <header className="flex items-center gap-2" style={{ padding: '10px 14px', borderBottom: `1px solid ${AMBER}33` }}>
        <Inbox size={15} style={{ color: AMBER }} />
        <span className="text-[13px] font-bold" style={{ color: 'var(--color-text)' }}>
          Dal campo, da rivedere
        </span>
        <span className="text-[10px] uppercase tracking-wider" style={{ fontFamily: F_MONO, color: AMBER }}>
          {items.machines.length > 0 && `${items.machines.length} macchin${items.machines.length === 1 ? 'a' : 'e'}`}
          {items.machines.length > 0 && items.components.length > 0 && ' · '}
          {items.components.length > 0 && `${items.components.length} pezz${items.components.length === 1 ? 'o' : 'i'}`}
        </span>
      </header>
      {rows.map(row => {
        const Icon = row.kind === 'machine' ? Cog : Package
        return (
          <div key={`${row.kind}-${row.id}`} className="flex items-center gap-3"
            style={{ padding: '8px 14px', borderTop: '1px solid var(--color-border-subtle)' }}>
            <Icon size={15} className="shrink-0" style={{ color: row.kind === 'machine' ? 'var(--color-primary)' : '#22d3ee' }} />
            <button onClick={() => open(row)} className="flex-1 min-w-0 text-left flex items-center gap-2 group">
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold truncate group-hover:underline" style={{ color: 'var(--color-text)' }}>
                  {row.name}
                </span>
                <span className="block text-[10px] uppercase tracking-wider truncate" style={{ fontFamily: F_MONO, color: 'var(--color-text-faint)' }}>
                  {[row.kind === 'component' && row.where ? `su ${row.where}` : row.where, row.by, row.at ? timeAgo(row.at) : null].filter(Boolean).join(' · ')}
                </span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-faint" />
            </button>
            <button onClick={() => markReviewed(row)} disabled={busy === row.id}
              className="flex items-center gap-1.5 text-[12px] font-bold shrink-0 transition-colors disabled:opacity-50"
              style={{ padding: '6px 10px', borderRadius: 2, color: '#22c55e', background: 'rgba(34,197,94,0.1)' }}>
              <Check size={13} /> Rivisto
            </button>
          </div>
        )
      })}
    </section>
  )
}
