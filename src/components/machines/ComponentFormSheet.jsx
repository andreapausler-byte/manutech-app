/**
 * ComponentFormSheet — Aggiungere o correggere un pezzo
 *
 * Per il tecnico è tutto "pezzo": alcuni ne hanno altri dentro.
 *   Imbottigliatrice Kosme
 *     ├─ Sciacquatrice
 *     ├─ Riempitrice  → Valvola di riempimento, Cono di centraggio
 *     └─ Tappatore    → Testa tappante
 *
 * Dove va il pezzo lo dice da dove lo si aggiunge: dall'elenco va sulla
 * macchina, dalla scheda di un pezzo va dentro quel pezzo. Niente scelta
 * "dove sta" qui: spostare un pezzo è riorganizzare l'anagrafica, e si fa
 * dalla console. Il server rifiuta comunque il terzo livello (071).
 *
 * In vista nome e foto della targhetta; il resto in «Altri dati».
 */

import { useState } from 'react'
import { Package, Save, Trash2 } from 'lucide-react'
import { db } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../hooks/useToast'
import { useHaptic } from '../../hooks/useHaptic'
import { useImageCompressor } from '../../hooks/useImageCompressor'
import { FormSheet, Field, BigInput, BigTextarea, SaveButton, PhotoTile, MoreFields } from './FieldFormParts'
import { buildNameplate, toYear } from '../../lib/nameplate'
import { pickImage, uploadFieldPhoto } from '../../lib/fieldPhoto'

export default function ComponentFormSheet({ machine, components, component = null, parentId = null, onClose, onSaved, onDeleted }) {
  const editing = !!component
  const { user } = useAuth()
  const toast = useToast()
  const haptic = useHaptic()
  const { compress } = useImageCompressor()

  const hasChildren = editing && components.some(c => c.parent_id === component.id)
  const parentName = components.find(c => c.id === (editing ? component.parent_id : parentId))?.name

  const [form, setForm] = useState(() => ({
    name: component?.name || '',
    manufacturer: component?.manufacturer || '',
    model: component?.model || '',
    serial_number: component?.serial_number || '',
    year: component?.year ? String(component.year) : '',
    nameplate: component?.nameplate?.text || '',
    notes: component?.notes || '',
  }))
  const [plate, setPlate] = useState(null) // { file, preview }
  const [moreOpen, setMoreOpen] = useState(editing)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const set = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }))
  const yearInvalid = form.year.trim() !== '' && toYear(form.year) === null
  const canSave = form.name.trim().length > 0 && !yearInvalid
  const summary = [form.manufacturer, form.model, form.serial_number, form.year]
    .map(v => v.trim()).filter(Boolean).join(' · ')

  const pickPlate = () => pickImage(file => setPlate(prev => {
    if (prev?.preview) URL.revokeObjectURL(prev.preview)
    return { file, preview: URL.createObjectURL(file) }
  }))

  const uploadPlate = (target) => uploadFieldPhoto({
    machineId: machine.id, file: plate.file, compress, prefix: 'targhetta',
    name: `Targhetta · ${target.name}`, componentId: target.id, componentName: target.name,
    uploadedByName: user?.name || null,
  })

  const save = async () => {
    if (!canSave || saving) return
    setSaving(true)
    const fields = {
      name: form.name.trim(),
      manufacturer: form.manufacturer.trim() || null,
      model: form.model.trim() || null,
      serial_number: form.serial_number.trim() || null,
      year: toYear(form.year),
      notes: form.notes.trim() || null,
    }
    try {
      let saved
      if (editing) {
        let plateUrl = null
        if (plate) {
          try { plateUrl = await uploadPlate(component) }
          catch (e) { toast.error('La foto della targhetta non è partita'); console.warn(e?.message) }
        }
        const updates = { ...fields }
        const nameplate = buildNameplate(component.nameplate, form.nameplate, user, plateUrl)
        if (nameplate !== (component.nameplate || null)) updates.nameplate = nameplate
        saved = await db.updateMachineComponent(component.id, updates)
      } else {
        saved = await db.createMachineComponent({
          ...fields,
          machine_id: machine.id,
          parent_id: parentId || null,
          nameplate: buildNameplate(null, form.nameplate, user),
        })
        // La targhetta parte dopo il pezzo: il file va archiviato sotto di lui.
        if (plate) {
          try {
            const url = await uploadPlate(saved)
            saved = await db.updateMachineComponent(saved.id, {
              nameplate: buildNameplate(saved.nameplate, form.nameplate, user, url),
            })
          } catch (e) {
            toast.error('Pezzo salvato, ma la foto della targhetta non è partita')
            console.warn('[ComponentFormSheet] targhetta:', e?.message)
          }
        }
      }
      haptic.success()
      toast.success(editing ? 'Pezzo aggiornato' : `${saved.name} aggiunto${parentName ? ` dentro ${parentName}` : ''}`)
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
      ? `Eliminare «${component.name}»? I pezzi dentro restano, sulla macchina.`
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

  return (
    <FormSheet
      labelId="component-form-title"
      title={editing ? 'Modifica pezzo' : 'Nuovo pezzo'}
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

      <Field label="Foto della targhetta" hint="Motori, riduttori, pompe: la targhetta dice già quasi tutto.">
        <div className="grid grid-cols-2 gap-3">
          <PhotoTile label="Targhetta" preview={plate?.preview || component?.nameplate?.photo_url || null}
            onPick={pickPlate} onClear={plate ? () => setPlate(null) : null} />
        </div>
      </Field>

      <MoreFields open={moreOpen} onToggle={() => setMoreOpen(o => !o)} summary={summary}>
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
      </MoreFields>
    </FormSheet>
  )
}
