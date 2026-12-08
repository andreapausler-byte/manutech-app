/**
 * PlanFormSheet — Nuovo piano di manutenzione, dal telefono
 *
 * Il tecnico che ingrassa la catena del nastro ogni due settimane lo sa
 * meglio dell'ufficio: il piano lo crea lui, davanti alla macchina, e
 * può legarlo a un pezzo (la RPC `create_maintenance_plan` controlla che
 * il pezzo sia di questa macchina).
 *
 * Frequenza a chip — settimana, mese, trimestre… — con un campo per i
 * casi strani. Assegnatario: io, nessuno, o un collega.
 */

import { useEffect, useMemo, useState } from 'react'
import { CalendarClock, Save } from 'lucide-react'
import { db } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../hooks/useToast'
import { useHaptic } from '../../hooks/useHaptic'
import { FormSheet, Field, BigInput, BigTextarea, Chips, SaveButton } from './FieldFormParts'

const FREQUENCIES = [
  { id: 7, label: 'Settimana' },
  { id: 14, label: '2 settimane' },
  { id: 30, label: 'Mese' },
  { id: 90, label: 'Trimestre' },
  { id: 180, label: 'Semestre' },
  { id: 365, label: 'Anno' },
]
const WHOLE_MACHINE = '__machine__'
const NOBODY = '__nobody__'

export default function PlanFormSheet({ machine, components = [], componentId = null, onClose, onSaved }) {
  const { user } = useAuth()
  const toast = useToast()
  const haptic = useHaptic()

  const [colleagues, setColleagues] = useState([])
  const [name, setName] = useState('')
  const [frequency, setFrequency] = useState(30)
  const [customDays, setCustomDays] = useState('')
  const [target, setTarget] = useState(componentId || WHOLE_MACHINE)
  const [assignee, setAssignee] = useState(user?.id || NOBODY)
  const [instructions, setInstructions] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    db.getUsers()
      .then(list => setColleagues(list.filter(u =>
        (u.role === 'tecnico' || u.role === 'admin') && u.id !== user?.id && (!u.status || u.status === 'active'))))
      .catch(() => setColleagues([]))
  }, [user?.id])

  // I pezzi nell'ordine della scheda: gruppo, poi i suoi pezzi.
  const targetOptions = useMemo(() => {
    const top = components.filter(c => !c.parent_id)
    const out = [{ id: WHOLE_MACHINE, label: 'Tutta la macchina' }]
    for (const g of top) {
      out.push({ id: g.id, label: g.name })
      for (const p of components.filter(c => c.parent_id === g.id)) {
        out.push({ id: p.id, label: p.name, sub: g.name })
      }
    }
    return out
  }, [components])

  const assigneeOptions = [
    { id: user?.id || 'me', label: 'Io' },
    { id: NOBODY, label: 'Nessuno' },
    ...colleagues.map(c => ({ id: c.id, label: c.name })),
  ]

  const customValue = parseInt(customDays, 10)
  const days = customDays.trim() ? customValue : frequency
  const daysValid = Number.isFinite(days) && days >= 1 && days <= 3650
  const canSave = name.trim().length > 0 && daysValid

  const save = async () => {
    if (!canSave || saving) return
    setSaving(true)
    const person = assignee === NOBODY ? null
      : assignee === user?.id ? user
        : colleagues.find(c => c.id === assignee) || null
    try {
      const plan = await db.createMaintenancePlan({
        machine_id: machine.id,
        name: name.trim(),
        frequency_days: days,
        assigned_to: person?.id || null,
        assigned_to_name: person?.name || null,
        instructions: instructions.trim() || null,
        component_id: target === WHOLE_MACHINE ? null : target,
      })
      haptic.success()
      toast.success(`Piano «${plan?.name || name.trim()}» creato`)
      onSaved?.(plan)
    } catch (e) {
      toast.error('Errore: ' + (e.message || 'riprova'))
      setSaving(false)
    }
  }

  const component = components.find(c => c.id === componentId)

  return (
    <FormSheet
      labelId="plan-form-title"
      title="Nuovo piano di manutenzione"
      subtitle={component ? `${component.name} · ${machine.name}` : machine.name}
      icon={CalendarClock}
      tone="#22c55e"
      onClose={onClose}
      footer={
        <SaveButton onClick={save} disabled={!canSave} saving={saving} icon={Save}>
          Crea piano
        </SaveButton>
      }
    >
      <Field label="Cosa si fa *">
        <BigInput value={name} onChange={e => setName(e.target.value)} autoFocus
          placeholder="es. Ingrassaggio catena nastro" />
      </Field>

      <Field label="Ogni">
        <Chips options={FREQUENCIES} value={customDays.trim() ? null : frequency}
          onChange={(id) => { setCustomDays(''); setFrequency(id) }} />
        <div className="flex items-center gap-3" style={{ marginTop: 10 }}>
          <BigInput value={customDays} onChange={e => setCustomDays(e.target.value)} inputMode="numeric"
            placeholder="altro" style={{ width: 120, ...(customDays.trim() && !daysValid ? { borderColor: '#ef4444' } : {}) }} />
          <span className="text-[16px] text-secondary">giorni</span>
        </div>
      </Field>

      {targetOptions.length > 1 && (
        <Field label="Su">
          <Chips options={targetOptions} value={target} onChange={(id) => setTarget(id || WHOLE_MACHINE)} />
        </Field>
      )}

      <Field label="Chi lo fa">
        <Chips options={assigneeOptions} value={assignee} onChange={(id) => setAssignee(id || NOBODY)} />
      </Field>

      <Field label="Istruzioni">
        <BigTextarea value={instructions} onChange={e => setInstructions(e.target.value)} rows={3}
          placeholder="Cosa controllare, che grasso usare, a macchina ferma…" />
      </Field>
    </FormSheet>
  )
}
