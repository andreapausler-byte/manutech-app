/**
 * MachineFormScreen — Nuovo macchinario, o modifica della scheda, dal telefono
 *
 * Il tecnico in giro per lo stabilimento trova una macchina che in
 * anagrafica non c'è, o una scheda sbagliata: la sistema lì, e l'admin
 * la rivede dopo (migration 071: quello che crea un tecnico nasce "da
 * rivedere").
 *
 * In vista solo quello che si fa con i guanti:
 *   - il nome, con i doppioni in vista mentre lo scrivi: "esiste già?"
 *     è la domanda che evita due schede per la stessa macchina;
 *   - l'area, a chip colorate come sulla mappa;
 *   - due foto: la macchina e la sua targhetta. La targhetta è il dato
 *     vero; costruttore, modello e matricola si ricavano da lì.
 * Il resto (costruttore, modello, anno, matricola, targa a testo, note)
 * sta in «Altri dati», chiuso quando si crea e aperto quando si corregge.
 *
 * Salvata una macchina nuova, si apre la sua scheda.
 */

import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Save, Search, X, ChevronRight } from 'lucide-react'
import { db } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../hooks/useToast'
import { useHaptic } from '../../hooks/useHaptic'
import { useImageCompressor } from '../../hooks/useImageCompressor'
import { Field, BigInput, BigTextarea, Chips, SaveButton, PhotoTile, MoreFields } from './FieldFormParts'
import { buildNameplate, toYear } from '../../lib/nameplate'
import { pickImage, uploadFieldPhoto } from '../../lib/fieldPhoto'

const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()

// Doppioni possibili: stesso nome a meno di maiuscole e accenti, o uno
// che contiene l'altro ("Kosme" dentro "Imbottigliatrice Kosme").
function similarMachines(list, name, selfId) {
  const q = norm(name)
  if (q.length < 3) return []
  return list
    .filter(m => m.id !== selfId)
    .filter(m => {
      const n = norm(m.name)
      return n === q || n.includes(q) || (n.length >= 4 && q.includes(n))
    })
    .slice(0, 3)
}

// Una foto scelta e non ancora caricata: il file e la sua anteprima.
function usePickedPhoto() {
  const [photo, setPhoto] = useState(null)
  useEffect(() => () => { if (photo?.preview) URL.revokeObjectURL(photo.preview) }, [photo])
  const pick = () => pickImage(file => setPhoto({ file, preview: URL.createObjectURL(file) }))
  return [photo, pick, () => setPhoto(null)]
}

export default function MachineFormScreen({ machine = null, onBack, onSaved, onOpenExisting }) {
  const editing = !!machine
  const { user } = useAuth()
  const toast = useToast()
  const haptic = useHaptic()
  const { compress } = useImageCompressor()

  const [areas, setAreas] = useState([])
  const [allMachines, setAllMachines] = useState([])
  const [form, setForm] = useState(() => ({
    name: machine?.name || '',
    area_id: machine?.area_id || null,
    manufacturer: machine?.manufacturer || '',
    model: machine?.model || '',
    serial_number: machine?.serial_number || '',
    year: machine?.year ? String(machine.year) : '',
    nameplate: machine?.nameplate?.text || '',
    description: machine?.description || '',
  }))
  const [photo, pickPhoto, clearPhoto] = usePickedPhoto()
  const [plate, pickPlate, clearPlate] = usePickedPhoto()
  const [moreOpen, setMoreOpen] = useState(editing)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    db.getAreas().then(setAreas).catch(() => setAreas([]))
    if (!editing) db.getMachines().then(setAllMachines).catch(() => setAllMachines([]))
  }, [editing])

  const set = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }))
  const duplicates = useMemo(
    () => (editing ? [] : similarMachines(allMachines, form.name, null)),
    [allMachines, form.name, editing],
  )

  const areaOptions = areas.map(a => ({ id: a.id, label: a.name, color: a.color || '#8b96a8' }))
  const yearInvalid = form.year.trim() !== '' && toYear(form.year) === null
  const canSave = form.name.trim().length > 0 && !yearInvalid
  const summary = [form.manufacturer, form.model, form.serial_number, form.year]
    .map(v => v.trim()).filter(Boolean).join(' · ')

  const upload = (machineId, file, name, prefix) => uploadFieldPhoto({
    machineId, file, compress, name, prefix, uploadedByName: user?.name || null,
  })

  // Le foto partono dopo la macchina: senza id non c'è dove archiviarle, e
  // se la rete cade a metà la macchina c'è comunque.
  const attachPhotos = async (created) => {
    const updates = {}
    let failed = false
    if (photo) {
      try { updates.photo_url = await upload(created.id, photo.file, 'Foto della macchina', 'foto') }
      catch (e) { failed = true; console.warn('[MachineFormScreen] foto macchina:', e?.message) }
    }
    if (plate) {
      try {
        const url = await upload(created.id, plate.file, 'Targhetta', 'targhetta')
        updates.nameplate = buildNameplate(created.nameplate, form.nameplate, user, url)
      } catch (e) { failed = true; console.warn('[MachineFormScreen] foto targhetta:', e?.message) }
    }
    if (failed) toast.error('Macchina salvata, ma una foto non è partita: rifalla dalla scheda')
    if (Object.keys(updates).length === 0) return created
    try { return await db.updateMachine(created.id, updates) }
    catch (e) { console.warn('[MachineFormScreen] foto non collegate:', e?.message); return created }
  }

  const handleSave = async () => {
    if (!canSave || saving) return
    setSaving(true)
    const area = areas.find(a => a.id === form.area_id) || null
    const payload = {
      name: form.name.trim(),
      area_id: form.area_id || null,
      manufacturer: form.manufacturer.trim() || null,
      model: form.model.trim() || null,
      serial_number: form.serial_number.trim() || null,
      year: toYear(form.year),
      description: form.description.trim() || null,
    }

    try {
      let saved
      if (editing) {
        // In modifica la macchina c'è già: la targhetta parte prima e
        // finisce nello stesso salvataggio.
        let plateUrl = null
        if (plate) {
          try { plateUrl = await upload(machine.id, plate.file, 'Targhetta', 'targhetta') }
          catch (e) { toast.error('La foto della targhetta non è partita'); console.warn(e?.message) }
        }
        const nameplate = buildNameplate(machine.nameplate, form.nameplate, user, plateUrl)
        if (nameplate !== (machine.nameplate || null)) payload.nameplate = nameplate
        // Il reparto segue l'area, ma solo se era ancora quello dell'area:
        // un reparto scritto a mano dall'ufficio resta com'è.
        const oldArea = areas.find(a => a.id === machine.area_id)
        if (form.area_id !== (machine.area_id || null)
            && (!machine.department || machine.department === oldArea?.name)) {
          payload.department = area?.name || null
        }
        saved = await db.updateMachine(machine.id, payload)
      } else {
        const nameplate = buildNameplate(null, form.nameplate, user)
        if (nameplate) payload.nameplate = nameplate
        saved = await db.createMachine({
          ...payload,
          department: area?.name || null,
          status: 'attivo',
          attachments: [],
        })
        saved = await attachPhotos(saved)
      }
      haptic.success()
      toast.success(editing ? 'Scheda aggiornata' : `${saved.name} aggiunto`)
      onSaved?.(saved)
    } catch (e) {
      toast.error('Errore: ' + (e.message || 'riprova'))
      setSaving(false)
    }
  }

  const platePreview = plate?.preview || machine?.nameplate?.photo_url || null

  return (
    <div className="min-h-screen min-h-[100dvh] bg-base flex flex-col">
      <header className="header-page flex items-center gap-[3vw] sticky top-0 z-10"
        style={{ padding: '2.5vw 4vw' }}>
        <button onClick={onBack} aria-label="Annulla"
          className="w-[56px] h-[56px] rounded-2xl flex items-center justify-center bg-surface-2 active:bg-surface-3 text-muted shrink-0">
          {editing ? <ArrowLeft size={24} /> : <X size={24} />}
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-bold text-themed truncate">{editing ? 'Modifica scheda' : 'Nuovo macchinario'}</h1>
          {editing && <p className="text-sm text-faint truncate">{machine.name}</p>}
        </div>
      </header>

      <div className="flex-1" style={{ padding: '5vw 5vw 140px' }}>
        <div className="flex flex-col gap-6">
          <Field label="Nome *">
            <BigInput value={form.name} onChange={set('name')} autoFocus={!editing}
              placeholder="es. Imbottigliatrice Kosme" enterKeyHint="done" />
            {duplicates.length > 0 && (
              <div className="rounded-2xl overflow-hidden" style={{ marginTop: 10, border: '1px solid rgba(245,158,11,0.35)', background: 'rgba(245,158,11,0.07)' }}>
                <p className="font-mono text-[11px] uppercase tracking-wider" style={{ padding: '10px 14px 4px', color: '#f59e0b' }}>
                  Esiste già?
                </p>
                {duplicates.map(m => (
                  <button key={m.id} type="button"
                    onClick={() => { haptic.light(); onOpenExisting?.(m) }}
                    className="w-full flex items-center gap-3 text-left active:bg-surface-2"
                    style={{ minHeight: 60, padding: '0 14px', borderTop: '1px solid rgba(245,158,11,0.18)' }}>
                    <Search size={18} className="shrink-0" style={{ color: '#f59e0b' }} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[17px] font-semibold text-themed truncate">{m.name}</span>
                      {(m.department || m.model) && (
                        <span className="block text-[13px] text-faint truncate">{[m.department, m.model].filter(Boolean).join(' · ')}</span>
                      )}
                    </span>
                    <ChevronRight size={20} className="text-faint shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </Field>

          {areaOptions.length > 0 && (
            <Field label="Area">
              <Chips options={areaOptions} value={form.area_id} allowNone
                onChange={(id) => setForm(f => ({ ...f, area_id: id }))} />
            </Field>
          )}

          <Field label="Foto"
            hint="Con la targhetta in foto, costruttore, modello e matricola li completa anche l'ufficio.">
            <div className="grid grid-cols-2 gap-3">
              {!editing && (
                <PhotoTile label="Macchina" preview={photo?.preview} onPick={pickPhoto} onClear={clearPhoto} />
              )}
              <PhotoTile label="Targhetta" preview={platePreview} onPick={pickPlate}
                onClear={plate ? clearPlate : null} />
            </div>
          </Field>

          <MoreFields open={moreOpen} onToggle={() => setMoreOpen(o => !o)} summary={summary}>
            <Field label="Costruttore">
              <BigInput value={form.manufacturer} onChange={set('manufacturer')} placeholder="es. Kosme" />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Modello">
                <BigInput value={form.model} onChange={set('model')} placeholder="es. Barbera 24" />
              </Field>
              <Field label="Anno">
                <BigInput value={form.year} onChange={set('year')} inputMode="numeric" placeholder="es. 2019"
                  style={yearInvalid ? { borderColor: '#ef4444' } : undefined} />
              </Field>
            </div>

            <Field label="Matricola">
              <BigInput value={form.serial_number} onChange={set('serial_number')} placeholder="Numero di serie sulla targa"
                autoCapitalize="characters" />
            </Field>

            <Field label="Dati di targa" hint="Potenza, tensione, portata, pressione, IP…">
              <BigTextarea value={form.nameplate} onChange={set('nameplate')} rows={2}
                placeholder="es. 400V 50Hz · 7,5 kW · IP55" />
            </Field>

            <Field label="Note">
              <BigTextarea value={form.description} onChange={set('description')} rows={2}
                placeholder="Dove sta, a cosa serve, cosa sapere prima di toccarla" />
            </Field>
          </MoreFields>
        </div>
      </div>

      {/* kb-footer: con la tastiera aperta il Salva sale sopra i tasti. */}
      <div className="kb-footer fixed bottom-0 left-0 right-0 z-10 border-t border-token"
        style={{ background: 'var(--color-surface-1)', padding: '3vw 5vw', paddingBottom: 'max(4vw, env(safe-area-inset-bottom))' }}>
        <SaveButton onClick={handleSave} disabled={!canSave} saving={saving} icon={Save}>
          {editing ? 'Salva scheda' : 'Aggiungi macchinario'}
        </SaveButton>
      </div>
    </div>
  )
}
