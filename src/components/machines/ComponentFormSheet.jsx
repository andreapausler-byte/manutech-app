/**
 * ComponentFormSheet — Aggiungere o correggere un gruppo o un pezzo
 *
 * Due livelli dentro una macchina (migration 071):
 *   Imbottigliatrice Kosme
 *     ├─ Sciacquatrice
 *     ├─ Riempitrice  → Valvola di riempimento, Cono di centraggio
 *     └─ Tappatore    → Testa tappante
 *
 * Un "gruppo" non è un tipo a parte: è un pezzo della macchina che ha
 * pezzi dentro. Così si parte semplici (tre pezzi) e si scende solo dove
 * serve, senza riorganizzare niente.
 *
 * "Dove sta" sceglie il livello: sulla macchina, o dentro uno dei pezzi
 * di primo livello. Il server rifiuta il terzo livello; qui le scelte
 * che lo produrrebbero non compaiono proprio.
 */

import { useState } from 'react'
import { Package, Save, Trash2 } from 'lucide-react'
import { db } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../hooks/useToast'
import { useHaptic } from '../../hooks/useHaptic'
import { FormSheet, Field, BigInput, BigTextarea, Chips, SaveButton } from './FieldFormParts'
import { buildNameplate, toYear } from '../../lib/nameplate'

const ON_MACHINE = '__machine__'

export default function ComponentFormSheet({ machine, components, component = null, parentId = null, onClose, onSaved, onDeleted }) {
  const editing = !!component
  const { user } = useAuth()
  const toast = useToast()
  const haptic = useHaptic()

  const hasChildren = editing && components.some(c => c.parent_id === component.id)
  // Possibili contenitori: i pezzi di primo livello, tranne sé stesso.
  const groups = components.filter(c => !c.parent_id && c.id !== component?.id)

  const [form, setForm] = useState(() => ({
    name: component?.name || '',
    parent: (editing ? component.parent_id : parentId) || ON_MACHINE,
    manufacturer: component?.manufacturer || '',
    model: component?.model || '',
    serial_number: component?.serial_number || '',
    year: component?.year ? String(component.year) : '',
    nameplate: component?.nameplate?.text || '',
    notes: component?.notes || '',
  }))
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const set = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }))
  const parentName = groups.find(g => g.id === form.parent)?.name
  const yearInvalid = form.year.trim() !== '' && toYear(form.year) === null
  const canSave = form.name.trim().length > 0 && !yearInvalid

  const parentOptions = [
    { id: ON_MACHINE, label: 'Sulla macchina', sub: 'gruppo o pezzo' },
    ...groups.map(g => ({ id: g.id, label: `Dentro ${g.name}` })),
  ]

  const save = async () => {
    if (!canSave || saving) return
    setSaving(true)
    const fields = {
      name: form.name.trim(),
      parent_id: form.parent === ON_MACHINE ? null : form.parent,
      manufacturer: form.manufacturer.trim() || null,
      model: form.model.trim() || null,
      serial_number: form.serial_number.trim() || null,
      year: toYear(form.year),
      notes: form.notes.trim() || null,
    }
    const nameplate = buildNameplate(component?.nameplate, form.nameplate, user)
    try {
      let saved
      if (editing) {
        const updates = { ...fields }
        if (nameplate !== (component.nameplate || null)) updates.nameplate = nameplate
        // parent_id solo se cambia: senza la 071 la colonna non c'è, e
        // correggere il nome non deve fallire per questo.
        if ((component.parent_id || null) === updates.parent_id) delete updates.parent_id
        saved = await db.updateMachineComponent(component.id, updates)
      } else {
        saved = await db.createMachineComponent({ ...fields, machine_id: machine.id, nameplate })
      }
      haptic.success()
      toast.success(editing ? 'Pezzo aggiornato' : `${saved.name} aggiunto${parentName ? ` in ${parentName}` : ''}`)
      onSaved?.(saved)
    } catch (e) {
      toast.error(e.message || 'Errore, riprova')
      setSaving(false)
    }
  }

  // Solo admin (comp_delete): il tasto non compare agli altri.
  const remove = async () => {
    if (!editing || deleting) return
    const msg = hasChildren
      ? `Eliminare «${component.name}»? I suoi pezzi restano, sulla macchina.`
      : `Eliminare «${component.name}»? Foto e documenti restano sulla macchina.`
    if (!confirm(msg)) return
    setDeleting(true)
    try {
      await db.deleteMachineComponent(component.id)
      haptic.success()
      toast.success('Pezzo eliminato')
      onDeleted?.(component)
    } catch (e) {
      toast.error(e.message || 'Errore, riprova')
      setDeleting(false)
    }
  }

  const title = editing
    ? 'Modifica pezzo'
    : (parentId ? 'Nuovo pezzo' : 'Nuovo gruppo o pezzo')

  return (
    <FormSheet
      labelId="component-form-title"
      title={title}
      subtitle={editing ? component.name : (parentName ? `dentro ${parentName}` : machine.name)}
      icon={Package}
      onClose={onClose}
      footer={
        <div className="flex gap-3">
          {editing && user?.role === 'admin' && (
            <button type="button" onClick={remove} disabled={deleting} aria-label="Elimina pezzo"
              className="w-[68px] h-[68px] rounded-2xl flex items-center justify-center shrink-0 active:bg-red-500/20"
              style={{ background: 'rgba(239,68,68,0.1)' }}>
              <Trash2 size={24} style={{ color: '#ef4444' }} />
            </button>
          )}
          <div className="flex-1">
            <SaveButton onClick={save} disabled={!canSave} saving={saving} icon={Save}>
              {editing ? 'Salva' : 'Aggiungi'}
            </SaveButton>
          </div>
        </div>
      }
    >
      <Field label="Nome *">
        <BigInput value={form.name} onChange={set('name')} autoFocus={!editing}
          placeholder={parentId ? 'es. Testa tappante' : 'es. Riempitrice'} />
      </Field>

      {groups.length > 0 && (
        <Field label="Dove sta"
          hint={hasChildren ? `«${component.name}» ha già dei pezzi: resta sulla macchina.` : null}>
          {hasChildren
            ? <Chips options={parentOptions.slice(0, 1)} value={ON_MACHINE} onChange={() => {}} />
            : <Chips options={parentOptions} value={form.parent}
                onChange={(id) => setForm(f => ({ ...f, parent: id || ON_MACHINE }))} />}
        </Field>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Costruttore">
          <BigInput value={form.manufacturer} onChange={set('manufacturer')} placeholder="es. SEW" />
        </Field>
        <Field label="Modello">
          <BigInput value={form.model} onChange={set('model')} placeholder="es. R47" />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Matricola">
          <BigInput value={form.serial_number} onChange={set('serial_number')} autoCapitalize="characters" />
        </Field>
        <Field label="Anno">
          <BigInput value={form.year} onChange={set('year')} inputMode="numeric" placeholder="es. 2019"
            style={yearInvalid ? { borderColor: '#ef4444' } : undefined} />
        </Field>
      </div>

      <Field label="Dati di targa" hint="Potenza, tensione, giri, rapporto, portata…">
        <BigTextarea value={form.nameplate} onChange={set('nameplate')} rows={2}
          placeholder="es. 0,75 kW · 1400 rpm · i=28,7" />
      </Field>

      <Field label="Note">
        <BigTextarea value={form.notes} onChange={set('notes')} rows={2}
          placeholder="Dove si trova, ricambi, cosa sapere" />
      </Field>
    </FormSheet>
  )
}
