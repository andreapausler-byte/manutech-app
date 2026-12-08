/**
 * WorkLogSheet — Registra un intervento, dal telefono
 *
 * «Ho cambiato la tenuta», «ho tarato la sonda»: quello che il tecnico ha
 * fatto sulla macchina, scritto lì davanti, finisce nello storico
 * interventi (`maintenance_logs`, la stessa RPC di sempre). È il gesto
 * che arricchisce la scheda più di ogni altro: la prossima volta la
 * domanda «com'è stato risolto?» ha una risposta.
 *
 * Si apre da due posti:
 *   · dal tasto Registra in fondo alla scheda → chiede «Su» (tutta la
 *     macchina o un pezzo), come il nuovo piano;
 *   · dalla scheda di un pezzo → è di quel pezzo, che sta nel sottotitolo.
 *
 * Una domanda obbligatoria (cosa hai fatto), il resto si salta: durata a
 * chip, note, foto e documenti.
 */

import { useMemo, useState } from 'react'
import { CheckCircle } from 'lucide-react'
import { db } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../hooks/useToast'
import { useHaptic } from '../../hooks/useHaptic'
import { WorkLogIcon } from '../icons/Pictograms'
import { FormSheet, Field, BigInput, BigTextarea, Chips, SaveButton } from './FieldFormParts'
import LogAttachmentsPicker from './LogAttachmentsPicker'
import { WHOLE_MACHINE, pieceOptions } from './pieceOptions'

const DURATIONS = [
  { id: 15, label: '15 min' },
  { id: 30, label: '30 min' },
  { id: 60, label: '1 ora' },
  { id: 120, label: '2 ore' },
  { id: 240, label: '4 ore' },
]
const MAX_MINUTES = 7 * 24 * 60

export default function WorkLogSheet({ machine, components = [], componentId = null, onClose, onSaved }) {
  const { user } = useAuth()
  const toast = useToast()
  const haptic = useHaptic()

  const [title, setTitle] = useState('')
  const [target, setTarget] = useState(componentId || WHOLE_MACHINE)
  const [minutes, setMinutes] = useState(null)
  const [customMinutes, setCustomMinutes] = useState('')
  const [note, setNote] = useState('')
  const [files, setFiles] = useState([])
  const [attaching, setAttaching] = useState(false)
  const [saving, setSaving] = useState(false)

  const targets = useMemo(() => pieceOptions(components), [components])

  const custom = parseInt(customMinutes, 10)
  const duration = customMinutes.trim() ? custom : minutes
  const durationValid = duration == null || (Number.isFinite(duration) && duration > 0 && duration <= MAX_MINUTES)
  const canSave = title.trim().length > 0 && durationValid && !attaching

  const fixed = components.find(c => c.id === componentId)
  const pieceId = target === WHOLE_MACHINE ? null : target
  const piece = components.find(c => c.id === pieceId)

  const save = async () => {
    if (!canSave || saving) return
    setSaving(true)
    try {
      await db.createMaintenanceLog({
        machine_id: machine.id,
        // Col pezzo lo storico del pezzo si popola da solo (ADR-012);
        // senza, è un intervento della macchina.
        component_id: pieceId,
        type: 'straordinaria',
        title: title.trim(),
        description: note.trim() || null,
        performed_by: user?.id,
        performed_by_name: user?.name,
        duration_minutes: duration ?? null,
        media: files,
        performed_at: new Date().toISOString(),
        org_id: user?.org_id,
      })
      haptic.success()
      toast.success(piece ? `Intervento registrato su ${piece.name}` : 'Intervento registrato')
      onSaved?.(files)
    } catch (e) {
      toast.error('Errore: ' + (e.message || 'riprova'))
      setSaving(false)
    }
  }

  return (
    <FormSheet
      labelId="work-log-title"
      title="Registra intervento"
      subtitle={fixed ? `${fixed.name} · ${machine.name}` : machine.name}
      icon={WorkLogIcon}
      tone="#22c55e"
      onClose={onClose}
      footer={
        <SaveButton onClick={save} disabled={!canSave} saving={saving} icon={CheckCircle}>
          Registra
        </SaveButton>
      }
    >
      <Field label="Cosa hai fatto *">
        <BigInput value={title} onChange={e => setTitle(e.target.value)} autoFocus
          placeholder="es. Sostituita tenuta meccanica" />
      </Field>

      {!componentId && targets.length > 1 && (
        <Field label="Su">
          <Chips options={targets} value={target} onChange={(id) => setTarget(id || WHOLE_MACHINE)} />
        </Field>
      )}

      <Field label="Quanto ci hai messo">
        <Chips options={DURATIONS} value={customMinutes.trim() ? null : minutes} allowNone
          onChange={(id) => { setCustomMinutes(''); setMinutes(id) }} />
        <div className="flex items-center gap-3" style={{ marginTop: 10 }}>
          <BigInput value={customMinutes} onChange={e => setCustomMinutes(e.target.value)} inputMode="numeric"
            placeholder="altro" aria-label="Minuti"
            style={{ width: 120, ...(customMinutes.trim() && !durationValid ? { borderColor: '#ef4444' } : {}) }} />
          <span className="text-[16px] text-secondary">minuti</span>
        </div>
      </Field>

      <Field label="Note">
        <BigTextarea value={note} onChange={e => setNote(e.target.value)} rows={3}
          placeholder="Ricambi usati, cosa controllare la prossima volta…" />
      </Field>

      <Field label="Foto e documenti">
        <LogAttachmentsPicker mobile machineId={machine.id} media={files}
          onChange={setFiles} onBusyChange={setAttaching} />
      </Field>

      <p className="text-[13px] text-faint leading-relaxed">
        Finisce nello storico interventi della macchina{piece ? `, con il pezzo ${piece.name}` : ''}.
      </p>
    </FormSheet>
  )
}
