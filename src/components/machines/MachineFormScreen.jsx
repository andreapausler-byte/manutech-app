/**
 * MachineFormScreen — Nuovo macchinario, o modifica della scheda, dal telefono
 *
 * Il tecnico in giro per lo stabilimento trova una macchina che in
 * anagrafica non c'è, o una scheda con il modello sbagliato: la sistema
 * lì, e l'admin la rivede dopo (migration 071: quello che crea un
 * tecnico nasce "da rivedere").
 *
 * Cosa chiede, nell'ordine in cui lo si ha davanti:
 *   - il nome, con i doppioni in vista mentre lo scrivi: "esiste già?"
 *     è la domanda che evita due schede per la stessa macchina;
 *   - l'area, a chip colorate come sulla mappa — niente reparto a testo
 *     libero, che diventava "Cantina", "cantina " e "CANTINA";
 *   - costruttore, modello, matricola, anno;
 *   - i dati di targa così come si leggono (potenza, tensione, portata);
 *   - una foto, solo alla creazione: le altre si aggiungono dal tab Foto.
 *
 * Salvata una macchina nuova, si apre la sua scheda: il passo dopo è
 * quasi sempre aggiungere i gruppi e i pezzi.
 */

import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Camera, Save, Search, X, ChevronRight } from 'lucide-react'
import { db } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../hooks/useToast'
import { useHaptic } from '../../hooks/useHaptic'
import { useImageCompressor } from '../../hooks/useImageCompressor'
import { Field, BigInput, BigTextarea, Chips, SaveButton } from './FieldFormParts'
import { buildNameplate, toYear } from '../../lib/nameplate'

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
  const [photo, setPhoto] = useState(null) // { file, preview }
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    db.getAreas().then(setAreas).catch(() => setAreas([]))
    if (!editing) db.getMachines().then(setAllMachines).catch(() => setAllMachines([]))
  }, [editing])

  useEffect(() => () => { if (photo?.preview) URL.revokeObjectURL(photo.preview) }, [photo])

  const set = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }))
  const duplicates = useMemo(
    () => (editing ? [] : similarMachines(allMachines, form.name, null)),
    [allMachines, form.name, editing],
  )

  const areaOptions = areas.map(a => ({ id: a.id, label: a.name, color: a.color || '#8b96a8' }))
  const yearInvalid = form.year.trim() !== '' && toYear(form.year) === null
  const canSave = form.name.trim().length > 0 && !yearInvalid

  const pickPhoto = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.capture = 'environment'
    input.onchange = (e) => {
      const file = e.target.files?.[0]
      if (!file) return
      haptic.light()
      setPhoto(prev => {
        if (prev?.preview) URL.revokeObjectURL(prev.preview)
        return { file, preview: URL.createObjectURL(file) }
      })
    }
    input.click()
  }

  // La foto parte dopo la macchina: senza id non c'è dove archiviarla, e
  // se la rete cade a metà la macchina c'è comunque.
  const attachPhoto = async (created) => {
    try {
      const { file } = await compress(photo.file)
      const url = await db.uploadFile('attachments', `${created.id}/foto-${Date.now()}`, file)
      await db.addMachineAttachment(created.id, {
        url, type: 'image', category: 'foto',
        name: photo.file.name || 'Foto dal campo',
        uploaded_by_name: user?.name || null,
      })
      return await db.updateMachine(created.id, { photo_url: url })
    } catch (e) {
      toast.error('Macchina salvata, ma la foto non è partita: riprova dal tab Foto')
      console.warn('[MachineFormScreen] foto non caricata:', e?.message)
      return created
    }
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
    const nameplate = buildNameplate(machine?.nameplate, form.nameplate, user)
    if (nameplate !== (machine?.nameplate || null)) payload.nameplate = nameplate

    try {
      let saved
      if (editing) {
        // Il reparto segue l'area, ma solo se era ancora quello dell'area:
        // un reparto scritto a mano dall'ufficio resta com'è.
        const oldArea = areas.find(a => a.id === machine.area_id)
        if (form.area_id !== (machine.area_id || null)
            && (!machine.department || machine.department === oldArea?.name)) {
          payload.department = area?.name || null
        }
        saved = await db.updateMachine(machine.id, payload)
      } else {
        saved = await db.createMachine({
          ...payload,
          department: area?.name || null,
          status: 'attivo',
          attachments: [],
        })
        if (photo) saved = await attachPhoto(saved)
      }
      haptic.success()
      toast.success(editing ? 'Scheda aggiornata' : `${saved.name} aggiunto`)
      onSaved?.(saved)
    } catch (e) {
      toast.error('Errore: ' + (e.message || 'riprova'))
      setSaving(false)
    }
  }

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
              placeholder="es. Imbottigliatrice Kosme" enterKeyHint="next" />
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

          <Field label="Dati di targa"
            hint="Quello che leggi sulla targhetta: potenza, tensione, portata, pressione, IP…">
            <BigTextarea value={form.nameplate} onChange={set('nameplate')} rows={3}
              placeholder={'es. 400V 50Hz · 7,5 kW · IP55\n6000 bott/h'} />
          </Field>

          <Field label="Note">
            <BigTextarea value={form.description} onChange={set('description')} rows={2}
              placeholder="Dove sta, a cosa serve, cosa sapere prima di toccarla" />
          </Field>

          {!editing && (
            <Field label="Foto" hint="La targhetta o la macchina intera. Le altre si aggiungono dal tab Foto.">
              {photo ? (
                <div className="relative rounded-2xl overflow-hidden" style={{ aspectRatio: '4 / 3', background: 'var(--color-surface-2)' }}>
                  <img src={photo.preview} alt="" className="w-full h-full object-cover" />
                  <button type="button" onClick={() => setPhoto(null)} aria-label="Togli la foto"
                    className="absolute w-[56px] h-[56px] rounded-2xl flex items-center justify-center"
                    style={{ top: 8, right: 8, background: 'rgba(0,0,0,0.6)' }}>
                    <X size={24} style={{ color: '#fff' }} />
                  </button>
                </div>
              ) : (
                <button type="button" onClick={pickPhoto}
                  className="w-full flex items-center justify-center gap-3 press-scale"
                  style={{ minHeight: 68, borderRadius: 16, fontSize: 17, fontWeight: 700, background: 'rgba(34,197,94,0.08)', border: '1.5px dashed rgba(34,197,94,0.45)', color: '#22c55e' }}>
                  <Camera size={24} /> Scatta foto
                </button>
              )}
            </Field>
          )}
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 z-10 border-t border-token"
        style={{ background: 'var(--color-surface-1)', padding: '3vw 5vw', paddingBottom: 'max(4vw, env(safe-area-inset-bottom))' }}>
        <SaveButton onClick={handleSave} disabled={!canSave} saving={saving} icon={Save}>
          {editing ? 'Salva scheda' : 'Aggiungi macchinario'}
        </SaveButton>
      </div>
    </div>
  )
}
