/**
 * AdminMachines v6.0 — Premium area view con quick actions
 */

import { useState, useEffect, useMemo, useRef } from 'react'
import { db } from '../../lib/supabase'
import { isReportOpen } from '../../lib/constants'
import { EmptyState, Spinner } from '../../components/ui'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../hooks/useToast'
import { useImageCompressor } from '../../hooks/useImageCompressor'
import { useV6Navigate } from '../../contexts/V6NavigateContext'
import { hasPlantMap } from '../../lib/plantMap'
import PageHeader from '../../components/layout/PageHeader'
import { findNavItem } from '../../lib/adminNav'
import MachineDetailSheet from './machines/MachineDetailSheet'
import ReportDetailModal from './reports/ReportDetailModal'
import MachineFormModal from './machines/MachineFormModal'
import PlanFormModal from './machines/PlanFormModal'
import LogFormModal from './machines/LogFormModal'
import MaintenanceLogModal from '../../components/machines/MaintenanceLogModal'
import { useMaintenanceLogEdit } from '../../hooks/useMaintenanceLogEdit'
import CSVImportModal from './machines/CSVImportModal'
import ComponentFormModal from './machines/ComponentFormModal'
import AreaManagerModal from './machines/AreaManagerModal'
import RegistryReviewPanel from './machines/RegistryReviewPanel'
import CompletenessRow from './machines/CompletenessRow'
import MachineKindIcon from '../../components/icons/MachineKindIcon'
import { machineCover, machineKind } from '../../lib/machineVisual'
import { machineCompleteness } from '../../lib/machineCompleteness'
import { sortMachines } from '../../lib/machineOrder'
import { buildNameplate } from '../../lib/nameplate'
import { MACHINE_DOC_CATEGORY_BY_ID } from '../../lib/machineDocCategories'
import { machineUrl } from '../../lib/machineLink'
import QRCode from 'qrcode'
import {
  Plus, Cog, Search, Map, MapPin, ChevronDown, X,
} from 'lucide-react'

const NAV_ITEM = findNavItem('machines')

export default function AdminMachines({ onOpenAssistant, initialMachineId }) {
  const { user } = useAuth()
  const toast = useToast()
  const logEdit = useMaintenanceLogEdit(user)
  const { compress } = useImageCompressor()
  const navigate = useV6Navigate()
  const [machines, setMachines] = useState([])
  const [reports, setReports] = useState([])
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [areas, setAreas] = useState([])
  const [showAreaManager, setShowAreaManager] = useState(false)
  const [collapsedAreas, setCollapsedAreas] = useState({})
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState(null)
  const [search, setSearch] = useState('')
  const [form, setForm] = useState({ name: '', department: '', description: '', notes: '', model: '', serial_number: '', manufacturer: '', year: '', area_id: '' })
  const [photoUrl, setPhotoUrl] = useState('')

  // Detail
  const [sel, setSel] = useState(null)
  const [qrDataUrl, setQrDataUrl] = useState(null)
  const [plans, setPlans] = useState([])
  const [logs, setLogs] = useState([])
  const [planLastLogs, setPlanLastLogs] = useState({})
  const [detailTab, setDetailTab] = useState('overview')
  // Cartella della Documentazione su cui aprire la scheda (dalla riga
  // «cosa manca» della card: un clic sullo schema elettrico spento porta
  // dritto in Schemi Elettrici).
  const [initialDocsFolder, setInitialDocsFolder] = useState(null)
  // Scheda aperta con le frecce (non dalla lista): lo sfondo non si
  // ridisegna, così il passaggio da una macchina all'altra non lampeggia.
  const [detailByArrows, setDetailByArrows] = useState(false)
  // Ultima macchina chiesta: con le frecce le risposte possono arrivare in
  // disordine, vale solo quella dell'ultima.
  const detailRequest = useRef(null)

  // Report detail
  const [selectedReport, setSelectedReport] = useState(null)

  // Plan form
  const [showPlanForm, setShowPlanForm] = useState(false)
  const [editingPlan, setEditingPlan] = useState(null)
  const [planForm, setPlanForm] = useState({ name: '', frequency_days: 30, assigned_to: '', instructions: '', component_id: '' })

  // Log form
  const [showLogForm, setShowLogForm] = useState(false)
  const [editingLog, setEditingLog] = useState(null)
  // Intervento aperto in lettura dalla scheda (MaintenanceLogModal). Le
  // correzioni, da lì o dal modulo completo, passano dallo stesso hook:
  // in cronologia resta il prima → dopo.
  const [openLog, setOpenLog] = useState(null)
  const [logForm, setLogForm] = useState({ title: '', description: '', duration_minutes: '', parts_replaced: '', plan_id: '', component_id: '', is_external: false, contractor_name: '', contractor_reference: '', media: [], performed_at: '' })

  // CSV
  const [showCSVImport, setShowCSVImport] = useState(false)
  const [csvData, setCsvData] = useState([])
  const [csvDefaultUser, setCsvDefaultUser] = useState('')

  // Components
  const [components, setComponents] = useState([])
  const [showComponentForm, setShowComponentForm] = useState(false)
  const [editingComponent, setEditingComponent] = useState(null)
  const [componentForm, setComponentForm] = useState({ name: '', type: '', manufacturer: '', model: '', serial_number: '', year: '', notes: '', parent_id: '', nameplate_text: '' })
  const [componentUploading, setComponentUploading] = useState(false)
  // Caricamento in corso dalla console: { done, total, name } o null.
  const [uploadProgress, setUploadProgress] = useState(null)
  // I caricamenti si mettono in fila: un file alla volta, anche se ne
  // trascini altri mentre i primi stanno ancora salendo.
  const uploadQueue = useRef(Promise.resolve())

  // Components cache per machine (for card preview)
  const [moveMenuId, setMoveMenuId] = useState(null)

  // Biblioteca AI: stato indicizzazione in corso (per feedback UI)
  const [reindexing, setReindexing] = useState(false)

  // Helper: lancia l'indicizzazione AI con feedback utente (toast + stato).
  // Awaita il completamento, così l'utente sa quando la biblioteca è pronta.
  const triggerReindex = async (machineId) => {
    if (!machineId) return
    setReindexing(true)
    const toastId = toast.loading('Indicizzazione biblioteca AI in corso...')
    try {
      const res = await db.queueMachineReindex(machineId)
      if (res?.demo) {
        toast.dismiss(toastId)
        // Demo mode: nessun backend, silenzio (il contesto demo è già comunicato altrove)
      } else if (res?.ok) {
        toast.success(
          res.chunks > 0
            ? `Biblioteca AI aggiornata (${res.chunks} estratti)`
            : 'Biblioteca AI aggiornata',
          { id: toastId }
        )
      } else {
        toast.error('Indicizzazione AI fallita: ' + (res?.error || 'riprova più tardi'), { id: toastId })
      }
    } catch (err) {
      toast.error('Indicizzazione AI fallita: ' + (err.message || 'riprova'), { id: toastId })
    } finally {
      setReindexing(false)
    }
  }

  const load = async () => {
    setLoading(true)
    const [m, r, u, a] = await Promise.all([db.getMachines(), db.getReports(), db.getUsers(), db.getAreas()])
    setMachines(m); setReports(r); setUsers(u); setAreas(a)
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  // Arrivando dalla mappa impianto con una macchina scelta: la scheda si
  // apre da sola appena l'elenco è caricato, una volta.
  const [openedInitial, setOpenedInitial] = useState(false)
  useEffect(() => {
    if (!initialMachineId || openedInitial || loading) return
    setOpenedInitial(true)
    const m = machines.find(x => x.id === initialMachineId)
    if (m) openDetail(m)
  }, [initialMachineId, openedInitial, loading, machines]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── QR ──
  // Il QR è il link alla scheda (v5.38): la fotocamera del telefono lo
  // apre senza passare dall'app. Le etichette vecchie (JSON) restano
  // leggibili dallo scanner interno, vedi lib/machineLink.
  const generateQR = async (machine) => {
    try { return await QRCode.toDataURL(machineUrl(machine.id), { width: 400, margin: 2, errorCorrectionLevel: 'H' }) }
    catch { return null }
  }

  const downloadQR = async (machine) => {
    const url = await generateQR(machine)
    if (!url) return toast.error('Errore QR')
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    canvas.width = 500; canvas.height = 580
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 500, 580)
    const img = new window.Image()
    img.onload = () => {
      ctx.drawImage(img, 50, 20, 400, 400)
      ctx.fillStyle = '#000'; ctx.font = 'bold 24px Arial'; ctx.textAlign = 'center'
      ctx.fillText(machine.name, 250, 460)
      if (machine.serial_number) { ctx.font = '16px Arial'; ctx.fillStyle = '#666'; ctx.fillText(`S/N: ${machine.serial_number}`, 250, 490) }
      ctx.font = '14px Arial'; ctx.fillStyle = '#999'; ctx.fillText('ManuTech — Inquadra con la fotocamera: si apre la scheda', 250, 530)
      const link = document.createElement('a'); link.download = `QR-${machine.name.replace(/\s+/g, '-')}.png`; link.href = canvas.toDataURL('image/png'); link.click()
      toast.success('QR scaricato!')
    }
    img.src = url
  }

  // ── Detail ──
  const openDetail = async (machine, tab = 'overview', docsFolder = null, byArrows = false) => {
    detailRequest.current = machine.id
    setSel(machine); setDetailTab(tab); setInitialDocsFolder(docsFolder); setDetailByArrows(byArrows)
    // Mai i piani o i pezzi della macchina di prima sotto il nome di questa
    setQrDataUrl(null); setPlans([]); setLogs([]); setComponents([]); setPlanLastLogs({})
    const [url, p, l, comp] = await Promise.all([generateQR(machine), db.getMaintenancePlans(machine.id), db.getMaintenanceLogs(machine.id), db.getMachineComponents(machine.id)])
    if (detailRequest.current !== machine.id) return
    setQrDataUrl(url); setPlans(p); setLogs(l); setComponents(comp)
    const entries = await Promise.all(p.map(plan => db.getLastLogForPlan(plan.id).then(log => [plan.id, log])))
    if (detailRequest.current !== machine.id) return
    setPlanLastLogs(Object.fromEntries(entries))
  }

  const refreshDetail = async () => {
    if (!sel) return
    // La macchina si rilegge insieme al resto: rinominare o cancellare un
    // componente riscrive `attachments` lato server (trigger della 062), e
    // senza questa fetch la scheda mostrerebbe etichette che non esistono più.
    const [p, l, comp, machine] = await Promise.all([
      db.getMaintenancePlans(sel.id), db.getMaintenanceLogs(sel.id),
      db.getMachineComponents(sel.id), db.getMachine(sel.id).catch(() => null),
    ])
    setPlans(p); setLogs(l); setComponents(comp)
    if (machine) setSel(prev => (prev && prev.id === machine.id ? { ...prev, ...machine } : prev))
    const entries = await Promise.all(p.map(plan => db.getLastLogForPlan(plan.id).then(log => [plan.id, log])))
    setPlanLastLogs(Object.fromEntries(entries))
  }

  // ── Machine CRUD ──
  const openNew = () => { setEditing(null); setForm({ name: '', department: '', description: '', notes: '', model: '', serial_number: '', manufacturer: '', year: '', area_id: '', usage_instructions: '', maintenance_instructions: '' }); setPhotoUrl(''); setShowForm(true) }
  const openEdit = (m) => { setEditing(m); setForm({ name: m.name, department: m.department||'', description: m.description||'', notes: m.notes||'', model: m.model||'', serial_number: m.serial_number||'', manufacturer: m.manufacturer||'', year: m.year||'', area_id: m.area_id||'', usage_instructions: m.usage_instructions||'', maintenance_instructions: m.maintenance_instructions||'' }); setPhotoUrl(m.photo_url||''); setShowForm(true); setSel(null) }

  const uploadPhoto = () => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*'
    input.onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return
      try {
        const { file } = await compress(f)
        const url = await db.uploadFile('attachments', `photo-${Date.now()}`, file)
        setPhotoUrl(url); toast.success('Foto caricata')
      } catch (err) { toast.error('Errore upload: ' + (err.message || 'riprova')) }
    }
    input.click()
  }

  // ── Inline doc updates from detail sheet ──
  const updateMachineField = async (field, value) => {
    if (!sel) return
    try {
      const updated = await db.updateMachine(sel.id, { [field]: value })
      setSel(prev => ({ ...prev, ...updated }))
      toast.success('Salvato')
      // Re-indicizza se il campo è testuale indicizzabile
      if (field === 'usage_instructions' || field === 'maintenance_instructions') {
        triggerReindex(sel.id)
      }
    } catch (err) { toast.error('Errore: ' + (err.message || 'riprova')) }
  }

  // ── Caricare file sulla macchina ──
  // Tutto quello che entra dalla console passa da qui: scelta dal
  // computer, trascinamento su una cartella, file di un componente.
  //   - un file alla volta, in fila: ognuno passa da add_machine_attachment,
  //     che aggiunge solo il suo e mette autore e data (061/073). Prima la
  //     console riscriveva tutto l'elenco e, trascinando 5 file, ne
  //     restava uno;
  //   - le foto si comprimono come dal telefono (1920 px, JPEG);
  //   - una sola indicizzazione AI alla fine, se è entrato almeno un PDF.
  const uploadFilesToMachine = (files, category, component = null) => {
    const list = Array.from(files || [])
    const machineId = sel?.id
    if (!machineId || list.length === 0) return Promise.resolve()
    const run = async () => {
      let ok = 0, anyPdf = false
      const failed = []
      if (component) setComponentUploading(true)
      for (const [i, f] of list.entries()) {
        const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
        const isImage = f.type.startsWith('image/')
        if (!isPdf && !isImage) { failed.push(`${f.name}: carica PDF o immagini`); continue }
        if (category === 'foto' && !isImage) { failed.push(`${f.name}: in Galleria Foto vanno le immagini`); continue }
        setUploadProgress({ done: i, total: list.length, name: f.name })
        try {
          const file = isImage ? (await compress(f)).file : f
          const folder = component ? `${machineId}/${component.id}` : machineId
          const url = await db.uploadFile('attachments', `${folder}/${category}-${Date.now()}-${i}`, file)
          const attachments = await db.addMachineAttachment(machineId, {
            url, type: isPdf ? 'pdf' : 'image', category, name: f.name,
            component_id: component?.id || null, component_name: component?.name || null,
            uploaded_by_name: user?.name || null,
          })
          setSel(prev => (prev && prev.id === machineId ? { ...prev, attachments } : prev))
          ok++
          if (isPdf) anyPdf = true
        } catch (err) { failed.push(`${f.name}: ${err.message || 'errore'}`) }
      }
      setUploadProgress(null)
      if (component) setComponentUploading(false)
      const where = component ? ` su ${component.name}` : ''
      if (ok > 0 && failed.length === 0) toast.success(ok === 1 ? `File caricato${where}` : `${ok} file caricati${where}`)
      else if (ok > 0) toast.error(`${ok} caricati, ${failed.length} no — ${failed.join(' · ')}`)
      else if (failed.length > 0) toast.error(failed.join(' · '))
      if (anyPdf) triggerReindex(machineId)
    }
    uploadQueue.current = uploadQueue.current.then(run, run)
    return uploadQueue.current
  }

  // Apre la scelta file del computer, più file insieme.
  const pickFiles = (accept, onFiles) => {
    const input = document.createElement('input')
    input.type = 'file'; input.accept = accept; input.multiple = true
    input.onchange = (e) => { const fs = Array.from(e.target.files || []); if (fs.length) onFiles(fs) }
    input.click()
  }
  const acceptFor = (category) => (category === 'foto' ? 'image/*' : 'application/pdf,.pdf,image/*')

  const uploadToMachine = (_type, category) => pickFiles(acceptFor(category), fs => uploadFilesToMachine(fs, category))

  const uploadComponentFile = (component, category) => {
    if (!component || !sel) return
    pickFiles(acceptFor(category), fs => uploadFilesToMachine(fs, category, component))
  }

  // Archivia sotto un componente un file gia' caricato, o lo riporta al
  // macchinario (`component` null). Sposta un'etichetta, non un file:
  // l'URL non cambia, quindi galleria e indice AI non se ne accorgono.
  const setAttachmentComponent = async (attachment, component) => {
    if (!sel || !attachment?.url) return
    try {
      const attachments = await db.setMachineAttachmentComponent(
        sel.id, attachment.url, component?.id || null, component?.name || null)
      setSel(prev => ({ ...prev, attachments }))
      toast.success(component ? `Archiviato su ${component.name}` : 'Riportato al macchinario')
    } catch (err) { toast.error('Errore: ' + (err.message || 'riprova')) }
  }

  // Stella, cartella e nome di un file: cambia solo quel file (073),
  // individuato dall'URL. Un file arrivato intanto dal telefono resta.
  const editAttachment = async (attachment, changes, okMessage) => {
    if (!sel || !attachment?.url) return
    const machineId = sel.id
    try {
      const attachments = await db.updateMachineAttachment(machineId, attachment.url, changes)
      setSel(prev => (prev && prev.id === machineId ? { ...prev, attachments } : prev))
      if (okMessage) toast.success(okMessage)
      // L'indice AI etichetta i PDF con nome e cartella.
      if (attachment.type === 'pdf' && (changes.name || changes.category)) triggerReindex(machineId)
    } catch (err) { toast.error('Errore: ' + (err.message || 'riprova')) }
  }
  const toggleFavoriteAttachment = (attachment) => editAttachment(attachment, { is_favorite: !attachment.is_favorite })
  const setAttachmentCategory = (attachment, category) =>
    editAttachment(attachment, { category }, `Spostato in ${MACHINE_DOC_CATEGORY_BY_ID[category]?.label || category}`)
  const renameAttachment = (attachment, name) => editAttachment(attachment, { name }, 'Nome aggiornato')

  // Promuove (o toglie) una foto del feed macchina nella Galleria Foto.
  // Passa dalla RPC perche' la voce promossa porta con se' l'origine
  // (`promoted_from`), che un semplice updateMachine non saprebbe scrivere.
  const toggleMachineMedia = async (item) => {
    if (!sel) return
    try {
      const attachments = await db.toggleMachineMediaFeature(sel.id, item)
      setSel(prev => ({ ...prev, attachments }))
      toast.success(item.is_featured ? 'Rimossa dalla Galleria Foto' : 'Aggiunta alla Galleria Foto')
    } catch (err) { toast.error('Errore: ' + (err.message || 'riprova')) }
  }

  // Toglie il file dalla scheda (073). Il file resta nell'archivio: può
  // stare anche in un ticket, in una chat o in un intervento.
  const removeAttachment = async (attachment) => {
    if (!sel || !attachment?.url) return
    const machineId = sel.id
    try {
      const attachments = await db.removeMachineAttachment(machineId, attachment.url)
      setSel(prev => (prev && prev.id === machineId ? { ...prev, attachments } : prev))
      toast.success('File tolto dalla scheda')
      if (attachment.type === 'pdf') triggerReindex(machineId)
    } catch (err) { toast.error('Errore: ' + (err.message || 'riprova')) }
  }

  const saveMachine = async () => {
    if (!form.name.trim()) return
    try {
      // I file non passano dal modulo: si caricano nella scheda, in
      // Documentazione. Così salvare la scheda non riscrive mai l'elenco
      // dei file (e non cancella quelli arrivati intanto dal telefono).
      const data = { ...form, year: form.year ? parseInt(form.year) : null, area_id: form.area_id || null, photo_url: photoUrl || null }
      if (editing) {
        const updated = await db.updateMachine(editing.id, data)
        toast.success('Aggiornato')
        if (sel?.id === editing.id) setSel(prev => ({ ...prev, ...updated }))
        setShowForm(false); load()
      } else {
        const created = await db.createMachine({ ...data, sort_order: machines.length + 1 })
        toast.success('Creato: ora carica foto e documenti')
        setShowForm(false); load()
        // Macchina nuova: la scheda si apre su Documentazione, dove si
        // caricano manuali, schemi e foto.
        if (created?.id) openDetail(created, 'docs')
      }
    } catch (err) { toast.error('Errore: ' + (err.message || 'riprova')) }
  }

  const remove = async (id) => { if (!confirm('Eliminare?')) return; await db.deleteMachine(id); toast.success('Eliminato'); load(); if (sel?.id === id) setSel(null) }

  // ── Plans ──
  const openPlanForm = (plan = null) => {
    setEditingPlan(plan)
    setPlanForm(plan ? { name: plan.name, frequency_days: plan.frequency_days, assigned_to: plan.assigned_to || '', instructions: plan.instructions || '', component_id: plan.component_id || '' }
      : { name: '', frequency_days: 30, assigned_to: '', instructions: '', component_id: '' })
    setShowPlanForm(true)
  }

  const savePlan = async () => {
    if (!planForm.name.trim() || !sel) return
    try {
      const assignee = users.find(u => u.id === planForm.assigned_to)
      const data = { name: planForm.name.trim(), frequency_days: parseInt(planForm.frequency_days) || 30, machine_id: sel.id, assigned_to: planForm.assigned_to || null, assigned_to_name: assignee?.name || null, instructions: planForm.instructions || null, component_id: planForm.component_id || null, org_id: user?.org_id }
      if (editingPlan) { await db.updateMaintenancePlan(editingPlan.id, data); toast.success('Piano aggiornato') }
      else { await db.createMaintenancePlan(data); toast.success('Piano creato') }
      setShowPlanForm(false); await refreshDetail()
    } catch (e) { toast.error('Errore: ' + e.message) }
  }

  const deletePlan = async (id) => { if (!confirm('Eliminare questo piano?')) return; await db.deleteMaintenancePlan(id); toast.success('Eliminato'); refreshDetail() }

  // ── Logs ──
  // datetime-local richiede 'YYYY-MM-DDTHH:mm' in ora locale (no offset, no secondi)
  const toLocalDatetimeInput = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return ''
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  }

  const openLogForm = (planId = null, log = null) => {
    if (log) {
      setEditingLog(log)
      setLogForm({
        title: log.title || '',
        description: log.description || '',
        duration_minutes: log.duration_minutes != null ? String(log.duration_minutes) : '',
        parts_replaced: log.parts_replaced || '',
        plan_id: log.plan_id || '',
        component_id: log.component_id || '',
        is_external: !!log.is_external,
        contractor_name: log.contractor_name || '',
        contractor_reference: log.contractor_reference || '',
        media: Array.isArray(log.media) ? log.media : [],
        performed_at: toLocalDatetimeInput(log.performed_at),
      })
    } else {
      setEditingLog(null)
      const plan = planId ? plans.find(p => p.id === planId) : null
      // Se il piano nomina un pezzo, il log parte già su quel pezzo
      // (migration 063): resta correggibile, ma non va ricompilato.
      setLogForm({ title: plan?.name || '', description: '', duration_minutes: '', parts_replaced: '', plan_id: planId || '', component_id: plan?.component_id || '', is_external: false, contractor_name: '', contractor_reference: '', media: [], performed_at: '' })
    }
    setShowLogForm(true)
  }

  const saveLog = async () => {
    if (!logForm.title.trim() || !sel) return
    try {
      if (editingLog) {
        const updates = {
          title: logForm.title.trim(),
          description: logForm.description || null,
          component_id: logForm.component_id || null,
          duration_minutes: logForm.duration_minutes ? parseInt(logForm.duration_minutes) : null,
          parts_replaced: logForm.parts_replaced || null,
          is_external: !!logForm.is_external,
          contractor_name: logForm.is_external ? (logForm.contractor_name || null) : null,
          contractor_reference: logForm.is_external ? (logForm.contractor_reference || null) : null,
          media: Array.isArray(logForm.media) ? logForm.media : [],
        }
        if (logForm.performed_at) {
          const d = new Date(logForm.performed_at)
          if (!Number.isNaN(d.getTime())) updates.performed_at = d.toISOString()
        }
        const componentName = components.find(c => c.id === updates.component_id)?.name || null
        const updated = await logEdit.saveEdit(editingLog, updates, { componentName })
        if (!updated) return
        setShowLogForm(false)
        setEditingLog(null)
        await refreshDetail()
        return
      } else {
        await db.createMaintenanceLog({
          machine_id: sel.id,
          plan_id: logForm.plan_id || null,
          report_id: null,
          component_id: logForm.component_id || null,
          type: logForm.plan_id ? 'programmata' : 'straordinaria',
          title: logForm.title.trim(),
          description: logForm.description || null,
          performed_by: user?.id,
          performed_by_name: user?.name,
          duration_minutes: logForm.duration_minutes ? parseInt(logForm.duration_minutes) : null,
          parts_replaced: logForm.parts_replaced || null,
          performed_at: new Date().toISOString(),
          org_id: user?.org_id,
          is_external: !!logForm.is_external,
          contractor_name: logForm.is_external ? (logForm.contractor_name || null) : null,
          contractor_reference: logForm.is_external ? (logForm.contractor_reference || null) : null,
          media: Array.isArray(logForm.media) ? logForm.media : [],
        })
        toast.success('Intervento registrato')
      }
      setShowLogForm(false)
      setEditingLog(null)
      await refreshDetail()
      // Avvia indicizzazione AI (biblioteca tecnica)
      triggerReindex(sel.id)
    } catch (e) { toast.error('Errore: ' + e.message) }
  }

  const deleteLog = async (id) => {
    if (!confirm('Eliminare questo intervento? L\'azione non è reversibile.')) return
    try {
      await db.deleteMaintenanceLog(id)
      toast.success('Intervento eliminato')
      await refreshDetail()
      if (sel?.id) triggerReindex(sel.id)
    } catch (e) { toast.error('Errore: ' + e.message) }
  }

  // ── CSV ──
  const handleCSVFile = (e) => {
    const file = e.target.files[0]; if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const lines = ev.target.result.split('\n').map(l => l.trim()).filter(Boolean)
      const start = lines[0]?.toLowerCase().includes('attività') || lines[0]?.toLowerCase().includes('frequenza') ? 1 : 0
      const parsed = []
      for (let i = start; i < lines.length; i++) {
        const parts = lines[i].split(';').map(s => s.trim())
        if (parts.length >= 2 && parts[0] && parseInt(parts[1])) parsed.push({ name: parts[0], frequency_days: parseInt(parts[1]), instructions: parts[2] || '' })
      }
      setCsvData(parsed); setShowCSVImport(true)
    }
    reader.readAsText(file); e.target.value = ''
  }

  const importCSV = async () => {
    if (csvData.length === 0 || !sel) return
    const assignee = users.find(u => u.id === csvDefaultUser)
    try {
      await db.importMaintenancePlans(csvData.map(p => ({ machine_id: sel.id, name: p.name, frequency_days: p.frequency_days, assigned_to: csvDefaultUser || null, assigned_to_name: assignee?.name || null, instructions: p.instructions || null, org_id: user?.org_id })))
      toast.success(`${csvData.length} piani importati!`); setShowCSVImport(false); setCsvData([]); await refreshDetail()
    } catch (e) { toast.error('Errore: ' + e.message) }
  }

  // ── Components ──
  const openComponentForm = (comp = null) => {
    setEditingComponent(comp)
    setComponentForm(comp ? { name: comp.name, type: comp.type || '', manufacturer: comp.manufacturer || '', model: comp.model || '', serial_number: comp.serial_number || '', year: comp.year || '', notes: comp.notes || '', parent_id: comp.parent_id || '', nameplate_text: comp.nameplate?.text || '' }
      : { name: '', type: '', manufacturer: '', model: '', serial_number: '', year: '', notes: '', parent_id: '', nameplate_text: '' })
    setShowComponentForm(true)
  }

  const saveComponent = async () => {
    if (!componentForm.name.trim() || !sel) return
    try {
      const { nameplate_text, ...fields } = componentForm
      const data = { ...fields, year: componentForm.year ? parseInt(componentForm.year) : null, machine_id: sel.id, parent_id: componentForm.parent_id || null }
      // Gruppo e dati di targa (071) solo se cambiano: correggere il nome
      // non deve fallire su un database che la 071 non l'ha ancora.
      const nameplate = buildNameplate(editingComponent?.nameplate, nameplate_text, user)
      if (nameplate !== (editingComponent?.nameplate || null)) data.nameplate = nameplate
      if (editingComponent && (editingComponent.parent_id || null) === data.parent_id) delete data.parent_id
      if (editingComponent) { await db.updateMachineComponent(editingComponent.id, data); toast.success('Componente aggiornato') }
      else { await db.createMachineComponent(data); toast.success('Componente aggiunto') }
      setShowComponentForm(false); await refreshDetail()
    } catch (e) { toast.error('Errore: ' + e.message) }
  }

  const deleteComponent = async (id) => {
    await db.deleteMachineComponent(id)
    toast.success('Componente eliminato')
    refreshDetail()
  }

  // ── Areas ──
  const saveArea = async (id, data) => {
    try {
      if (id) { await db.updateArea(id, data); toast.success('Area aggiornata') }
      else { await db.createArea(data); toast.success('Area creata') }
      const a = await db.getAreas(); setAreas(a)
    } catch (e) { toast.error('Errore: ' + e.message) }
  }

  const deleteArea = async (id) => {
    try {
      await db.deleteArea(id); toast.success('Area eliminata')
      const a = await db.getAreas(); setAreas(a)
    } catch (e) { toast.error('Errore: ' + e.message) }
  }

  const toggleArea = (areaId) => setCollapsedAreas(prev => ({ ...prev, [areaId]: !prev[areaId] }))

  // ── Quick actions: move to area ──
  const moveMachineToArea = async (machine, targetAreaId) => {
    setMoveMenuId(null)
    const newAreaId = targetAreaId || null
    if ((machine.area_id || null) === newAreaId) return
    try {
      await db.updateMachine(machine.id, { area_id: newAreaId })
      setMachines(prev => prev.map(m => m.id === machine.id ? { ...m, area_id: newAreaId } : m))
      const areaName = newAreaId ? areas.find(a => a.id === newAreaId)?.name : 'Non assegnate'
      toast.success(`${machine.name} → ${areaName}`)
    } catch { toast.error('Errore spostamento') }
  }

  // ── Grouped machines ──
  const filtered = machines.filter(m => !search || m.name?.toLowerCase().includes(search.toLowerCase()) || m.department?.toLowerCase().includes(search.toLowerCase()))
  // Per id, e per nome solo i ticket vecchi che l'id non ce l'hanno: una
  // macchina rinominata si tiene le sue segnalazioni.
  const getReportsForMachine = (m) => reports.filter(r => (r.machine_id ? r.machine_id === m.id : r.machine === m.name))
  const incompleteCount = useMemo(
    () => machines.filter(m => machineCompleteness(m).done < 5).length,
    [machines]
  )
  const hasAreas = areas.length > 0

  const groupedMachines = useMemo(() => {
    const f = filtered
    const groups = []
    for (const area of areas) {
      const areaMs = sortMachines(f.filter(m => m.area_id === area.id))
      if (areaMs.length > 0 || !search) groups.push({ area, machines: areaMs })
    }
    const unassigned = sortMachines(f.filter(m => !m.area_id || !areas.find(a => a.id === m.area_id)))
    if (unassigned.length > 0 || (!search && areas.length > 0)) {
      groups.push({ area: null, machines: unassigned })
    }
    return groups
  }, [filtered, areas, search])

  // ── Frecce della scheda ──
  // Si scorre nell'ordine in cui le macchine si vedono: area per area, e con
  // una ricerca attiva solo tra i risultati. Si resta sullo stesso tab (e
  // nella stessa cartella dei documenti), per confrontare macchina con macchina.
  const browseOrder = useMemo(
    () => (hasAreas ? groupedMachines.flatMap(g => g.machines) : filtered),
    [hasAreas, groupedMachines, filtered]
  )
  const selIndex = sel ? browseOrder.findIndex(m => m.id === sel.id) : -1
  const detailNav = selIndex >= 0 && browseOrder.length > 1 ? {
    index: selIndex,
    total: browseOrder.length,
    prev: browseOrder[selIndex - 1] || null,
    next: browseOrder[selIndex + 1] || null,
    // Con un'altra finestra aperta sopra la scheda le frecce non spostano niente
    keys: !selectedReport && !openLog && !showForm && !showAreaManager && !showPlanForm && !showLogForm && !showCSVImport && !showComponentForm,
  } : null
  const goToMachine = (step, docsFolder = null) => {
    const target = browseOrder[selIndex + step]
    if (target) openDetail(target, detailTab, detailTab === 'docs' ? docsFolder : null, true)
  }

  // ── Card macchina ──
  // In alto la foto (o la macchina 3D se manca) con lo stato vero:
  // operativa, o quante segnalazioni aperte. Sotto nome, costruttore e la
  // riga «cosa manca»: un clic su un'icona spenta apre la scheda dove si
  // completa. Tutta la card apre la scheda.
  const MachineCard = ({ m }) => {
    const activeReports = getReportsForMachine(m).filter(isReportOpen)
    const active = activeReports.length
    const critical = activeReports.filter(r => r.severity === 'critica' || r.severity === 'alta').length
    const isMoving = moveMenuId === m.id
    const status = active === 0
      ? { label: 'Operativa', color: 'var(--color-success)' }
      : critical > 0
        ? { label: `${active} segnalazion${active === 1 ? 'e' : 'i'} · ${critical} critic${critical === 1 ? 'a' : 'he'}`, color: 'var(--color-danger)' }
        : { label: `${active} segnalazion${active === 1 ? 'e' : 'i'}`, color: 'var(--color-warning)' }
    const subtitle = [m.manufacturer, m.model].filter(Boolean).join(' · ')
    const cover = machineCover(m)
    const kind = cover ? null : machineKind(m)

    return (
      <div
        role="button" tabIndex={0}
        onClick={() => openDetail(m)}
        onKeyDown={(e) => { if (e.key === 'Enter') openDetail(m) }}
        className="rounded-2xl flex flex-col overflow-hidden relative cursor-pointer transition-all hover:-translate-y-0.5"
        style={{
          background: 'var(--color-card)',
          border: '1px solid var(--color-border)',
          boxShadow: 'var(--shadow-md)',
        }}
      >
        {/* Foto o macchina 3D, con lo stato */}
        <div className="relative w-full overflow-hidden"
          style={{ height: 150, background: 'linear-gradient(160deg, var(--color-surface-2), var(--color-surface-1))' }}>
          {cover ? (
            <img src={cover} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center" style={{ gap: 2, paddingTop: 14 }}>
              <MachineKindIcon machine={m} size={104} />
              <span className="font-mono text-[9px] uppercase tracking-[0.14em]" style={{ color: 'var(--color-text-faint)' }}>
                {kind ? `${kind.label} · senza foto` : 'Senza foto'}
              </span>
            </div>
          )}
          <span className="absolute flex items-center text-[11px] font-semibold rounded-full shadow-lg"
            style={{ top: 10, left: 10, gap: 6, padding: '4px 10px', background: 'rgba(10,12,16,0.82)', color: status.color, border: `1px solid ${status.color}` }}>
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: status.color }} />
            {status.label}
          </span>
        </div>

        {/* Nome, costruttore, cosa manca */}
        <div className="flex flex-col flex-1" style={{ padding: '12px 14px 12px', gap: 8 }}>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold truncate" title={m.name} style={{ color: 'var(--color-text)' }}>
              {m.name}
            </h3>
            <p className="text-[11px] truncate" style={{ color: 'var(--color-text-muted)', marginTop: 2 }}
              title={[subtitle, m.department].filter(Boolean).join(' · ')}>
              {subtitle || 'Costruttore e modello da completare'}
              {m.department && <span style={{ color: 'var(--color-text-faint)' }}> · {m.department}</span>}
            </p>
          </div>
          <CompletenessRow machine={m} size={30}
            onItemClick={(item) => (item.folder ? openDetail(m, 'docs', item.folder) : openEdit(m))} />
        </div>

        {/* Sposta | Scheda */}
        <div className="grid grid-cols-2"
          style={{ borderTop: '1px solid var(--color-border)', background: 'rgba(0, 0, 0, 0.12)' }}>
          <div className="relative">
            <button
              onClick={(e) => { e.stopPropagation(); if (hasAreas) setMoveMenuId(isMoving ? null : m.id) }}
              disabled={!hasAreas}
              className="w-full text-sm transition-colors hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                padding: '10px 0',
                color: isMoving ? 'var(--color-primary)' : 'var(--color-text-muted)',
                borderRight: '1px solid var(--color-border)',
              }}
            >
              Sposta
            </button>
            {isMoving && (
              <div
                className="absolute bottom-full left-0 rounded-xl shadow-2xl min-w-[200px] z-50 animate-fade-in"
                style={{ marginBottom: 8, padding: '8px 0', background: 'var(--color-surface-1)', border: '1px solid var(--color-border)' }}
                onClick={(e) => e.stopPropagation()}
              >
                <p className="text-[10px] uppercase tracking-wider font-semibold"
                  style={{ padding: '4px 12px', color: 'var(--color-text-muted)' }}>
                  Sposta in...
                </p>
                {areas.filter(a => a.id !== m.area_id).map(a => (
                  <button key={a.id} onClick={() => moveMachineToArea(m, a.id)}
                    className="flex items-center w-full text-sm text-left transition-colors hover:bg-white/5"
                    style={{ gap: 10, padding: '9px 12px', color: 'var(--color-text-secondary)' }}>
                    <div className="w-3 h-3 rounded-full shrink-0" style={{ background: a.color }} />
                    {a.name}
                  </button>
                ))}
                {m.area_id && (
                  <button onClick={() => moveMachineToArea(m, null)}
                    className="flex items-center w-full text-sm text-left transition-colors hover:bg-white/5"
                    style={{ gap: 10, padding: '9px 12px', color: 'var(--color-text-muted)', borderTop: '1px solid var(--color-border)', marginTop: 4 }}>
                    <div className="w-3 h-3 rounded-full shrink-0 bg-gray-500/50" />
                    Non assegnata
                  </button>
                )}
              </div>
            )}
          </div>
          <button
            onClick={(e) => { e.stopPropagation(); openDetail(m) }}
            className="text-sm font-medium transition-colors hover:bg-white/5"
            style={{ padding: '10px 0', color: 'var(--color-primary)' }}
          >
            Apri scheda
          </button>
        </div>
      </div>
    )
  }

  // Barra: ricerca, mappa (se l'org ha la planimetria), aree, nuovo.
  // Niente tasti «presto»: c'è solo quello che funziona.
  const toolbar = (
    <div className="flex items-center flex-wrap" style={{ gap: 10 }}>
      <div className="relative">
        <Search size={16} className="absolute top-1/2 -translate-y-1/2"
          style={{ left: 12, color: 'var(--color-text-muted)' }} />
        <input
          type="text"
          placeholder="Cerca macchina o reparto"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="text-sm rounded-lg w-64 focus:outline-none transition-colors"
          style={{
            padding: '8px 32px 8px 36px',
            background: 'var(--color-sidebar-bg)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text)',
          }}
        />
        {search && (
          <button aria-label="Cancella ricerca" onClick={() => setSearch('')}
            className="absolute top-1/2 -translate-y-1/2 rounded"
            style={{ right: 8, padding: 2, color: 'var(--color-text-muted)' }}>
            <X size={14} />
          </button>
        )}
      </div>

      {hasPlantMap(user?.org_id) && (
        <button
          onClick={() => navigate('plant-map')}
          title="Apri la mappa dell'impianto"
          className="press-scale rounded-lg flex items-center text-sm transition-colors"
          style={{
            gap: 8, padding: '8px 14px',
            background: 'var(--color-sidebar-bg)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text)',
          }}
        >
          <Map size={14} />
          <span>Mappa</span>
        </button>
      )}

      <button
        onClick={() => setShowAreaManager(true)}
        className="press-scale rounded-lg flex items-center text-sm transition-colors"
        style={{
          gap: 8, padding: '8px 14px',
          background: 'var(--color-sidebar-bg)',
          border: '1px solid var(--color-border)',
          color: 'var(--color-text)',
        }}
      >
        <MapPin size={14} />
        <span>Aree</span>
      </button>

      <button
        onClick={openNew}
        className="press-scale rounded-lg text-sm font-medium text-white transition-colors"
        style={{ padding: '8px 20px', background: 'var(--color-primary)' }}
      >
        <span className="flex items-center" style={{ gap: 8 }}>
          <Plus size={16} /> Nuova macchina
        </span>
      </button>
    </div>
  )

  return (
    <div className="animate-fade-in" onClick={() => setMoveMenuId(null)}>
      <PageHeader
        title={NAV_ITEM.label}
        description={`${NAV_ITEM.desc} · ${filtered.length} macchinari${incompleteCount > 0 ? ` · ${incompleteCount} schede da completare` : ''}`}
        actions={toolbar}
      />

      {!loading && (
        <RegistryReviewPanel machines={machines} refreshKey={`${machines.length}-${components.length}-${sel?.id || ''}`} onOpenMachine={openDetail} />
      )}

      {loading ? <Spinner /> : machines.length === 0 ? (
        <EmptyState icon="⚙️" title="Nessun macchinario" subtitle="Aggiungi i macchinari" />
      ) : hasAreas ? (
        /* ═══ GROUPED BY AREA — PREMIUM ═══ */
        <div className="flex flex-col" style={{ gap: 28 }}>
          {groupedMachines.map(({ area, machines: areaMachines }) => {
            const areaId = area?.id || '__unassigned'
            const isCollapsed = collapsedAreas[areaId]
            const areaColor = area?.color || '#6b7280'
            const areaActive = areaMachines.reduce((sum, m) => sum + getReportsForMachine(m).filter(isReportOpen).length, 0)
            return (
              <div key={areaId}>
                {/* ── Area Header Premium ── */}
                <button onClick={() => toggleArea(areaId)}
                  className="flex items-center gap-4 w-full rounded-2xl border border-token/30 hover:border-token/60 transition-all duration-300 group/area"
                  style={{ padding: '14px 20px', marginBottom: 14, background: `linear-gradient(135deg, ${areaColor}14, transparent 60%)` }}>
                  <div className="w-5 h-5 rounded-full shrink-0 ring-2 ring-white/10" style={{ background: areaColor, boxShadow: `0 0 16px ${areaColor}40` }} />
                  <div className="flex-1 text-left">
                    <span className="text-base font-bold text-themed">{area?.name || 'Non assegnate'}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-faint bg-surface-2 rounded-lg" style={{ padding: '4px 10px' }}>
                      {areaMachines.length} macchinar{areaMachines.length === 1 ? 'io' : 'i'}
                    </span>
                    {areaActive > 0 && (
                      <span className="text-[11px] font-bold rounded-lg bg-amber-500/10 text-amber-400" style={{ padding: '4px 8px' }}>
                        {areaActive} segnalaz.
                      </span>
                    )}
                    <ChevronDown size={18} className={`text-faint transition-transform duration-300 ${isCollapsed ? '-rotate-90' : ''}`} />
                  </div>
                </button>

                {/* ── Machines Grid ── */}
                {!isCollapsed && (
                  areaMachines.length === 0 ? (
                    <div className="flex flex-col items-center rounded-xl border border-dashed border-token/20" style={{ padding: '28px 0', gap: 6 }}>
                      <Cog size={32} className="text-faint/20" />
                      <p className="text-xs text-faint">Nessun macchinario in quest'area</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5 stagger-enter"
                      style={{ paddingLeft: 12, borderLeft: `3px solid ${areaColor}30` }}>
                      {areaMachines.map(m => (
                        <MachineCard key={m.id} m={m} />
                      ))}
                    </div>
                  )
                )}
              </div>
            )
          })}
        </div>
      ) : (
        /* ═══ FLAT VIEW (no areas) ═══ */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5 stagger-enter">
          {filtered.map(m => (
            <MachineCard key={m.id} m={m} />
          ))}
        </div>
      )}

      {/* Detail Sheet */}
      {sel && (
        <MachineDetailSheet
          key={sel.id}
          initialDocsFolder={initialDocsFolder}
          sel={sel} qrDataUrl={qrDataUrl} plans={plans} logs={logs}
          planLastLogs={planLastLogs} reports={reports}
          components={components}
          detailTab={detailTab} setDetailTab={setDetailTab}
          onClose={() => setSel(null)} onEdit={openEdit} onDelete={(id) => { remove(id) }} onDownloadQR={downloadQR}
          nav={detailNav} onNavigate={goToMachine} openedByArrows={detailByArrows}
          onOpenReport={(report) => setSelectedReport(report)}
          onOpenPlanForm={openPlanForm} onDeletePlan={deletePlan}
          onOpenLogForm={openLogForm} onEditLog={(log) => openLogForm(null, log)} onDeleteLog={deleteLog} onOpenLog={setOpenLog} onHandleCSVFile={handleCSVFile}
          onOpenComponentForm={openComponentForm} onDeleteComponent={deleteComponent}
          onUploadComponentFile={uploadComponentFile} onSetAttachmentComponent={setAttachmentComponent}
          componentUploading={componentUploading}
          onUploadToMachine={uploadToMachine} onUploadFilesToMachine={uploadFilesToMachine} onRemoveAttachment={removeAttachment} onToggleFavoriteAttachment={toggleFavoriteAttachment}
          onSetAttachmentCategory={setAttachmentCategory} onRenameAttachment={renameAttachment} uploadProgress={uploadProgress}
          onSaveField={updateMachineField} onToggleMachineMedia={toggleMachineMedia}
          onOpenAssistant={onOpenAssistant ? () => { const id = sel?.id; setSel(null); onOpenAssistant(id) } : undefined}
          reindexing={reindexing}
        />
      )}

      {/* Intervento registrato (dal Registro Interventi della scheda): dopo
          la scheda nel DOM, così le sta sopra come il modal del ticket */}
      {openLog && (
        <MaintenanceLogModal key={openLog.id} log={openLog}
          onClose={() => setOpenLog(null)}
          onChanged={() => { refreshDetail() }}
          onOpenReport={(rep) => {
            const target = reports.find(r => r.id === rep.id)
            if (target) { setOpenLog(null); setSelectedReport(target) }
            else toast.info('Segnalazione non più disponibile')
          }} />
      )}

      {/* Report Detail Modal (from machine detail, z-index above detail sheet) */}
      {selectedReport && (
        <ReportDetailModal
          selected={selectedReport}
          user={user}
          users={users}
          machines={machines}
          onClose={() => { setSelectedReport(null); load() }}
          onUpdate={(updates) => { setSelectedReport(s => s ? { ...s, ...updates } : null); load() }}
        />
      )}

      <MachineFormModal
        open={showForm} onClose={() => setShowForm(false)} editing={editing}
        form={form} setForm={setForm} photoUrl={photoUrl} setPhotoUrl={setPhotoUrl}
        areas={areas}
        onSave={saveMachine} onUploadPhoto={uploadPhoto}
      />

      <AreaManagerModal
        open={showAreaManager} onClose={() => setShowAreaManager(false)}
        areas={areas} onSave={saveArea} onDelete={deleteArea}
      />

      <PlanFormModal
        open={showPlanForm} onClose={() => setShowPlanForm(false)} editing={editingPlan}
        form={planForm} setForm={setPlanForm} users={users} components={components} onSave={savePlan}
      />

      <LogFormModal
        open={showLogForm} onClose={() => { setShowLogForm(false); setEditingLog(null) }}
        form={logForm} setForm={setLogForm} plans={plans} components={components} onSave={saveLog}
        editing={!!editingLog}
      />

      <CSVImportModal
        open={showCSVImport} onClose={() => setShowCSVImport(false)}
        csvData={csvData} users={users} defaultUser={csvDefaultUser}
        onDefaultUserChange={setCsvDefaultUser} onImport={importCSV}
      />

      <ComponentFormModal
        open={showComponentForm} onClose={() => setShowComponentForm(false)}
        editing={editingComponent} form={componentForm} setForm={setComponentForm}
        onSave={saveComponent}
        components={components}
      />
    </div>
  )
}
