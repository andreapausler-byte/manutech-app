/**
 * useMachineUpload — Portare un file nella scheda macchina, dal campo
 *
 * Tre gesti, uno solo dietro: scattare una foto, caricare foto che sono
 * già nel telefono e caricare un documento finiscono tutti in
 * `machines.attachments` via la RPC `add_machine_attachment` (migration
 * 061), perché `machines_update` è admin-only ma chi ha in mano la
 * macchina è l'operatore.
 *
 * Le foto passano dal compressore prima di partire: sulla rete di
 * stabilimento una foto da 4 MB non arriva, e nessuno riprova.
 *
 * Uso:
 *   const { capturePhoto, uploadPhotos, uploadDocument, busy } =
 *     useMachineUpload(machine, media.applyAttachments)
 *
 * Tutti accettano un componente opzionale: `capturePhoto(comp)`,
 * `uploadPhotos(comp)` e `uploadDocument(categoria, comp)` archiviano il
 * file sotto quel pezzo senza toglierlo dalla macchina.
 *
 * `uploadDocument('foto')` porta a `uploadPhotos`: il foglio «Cosa
 * carichi?» offre le foto come prima voce, e chi lo usa non deve sapere
 * che dietro c'è un altro picker.
 */

import { useCallback, useState } from 'react'
import { db } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from './useToast'
import { useHaptic } from './useHaptic'
import { useImageCompressor } from './useImageCompressor'

// Il picker nativo non ha un modo affidabile di dire "ho annullato" su
// tutti i browser: `cancel` è recente, e dove manca la promise resta
// pendente. Non è un problema — nessun effetto collaterale, e il tap
// successivo crea un input nuovo.
//
// Senza `capture` il telefono offre galleria, fotocamera e file: è il
// picker giusto per le foto già scattate. Con `capture` apre dritto la
// fotocamera.
function pickFiles(accept, { camera = false, multiple = false } = {}) {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    if (camera) input.setAttribute('capture', 'environment')
    input.onchange = e => resolve(Array.from(e.target.files || []))
    input.oncancel = () => resolve([])
    input.click()
  })
}

const isPdfFile = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')
// Alcuni Android consegnano le foto dalla galleria con `type` vuoto:
// l'estensione basta a riconoscerle.
const isImageFile = (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name || '')

// Il tasto Scatta è collegato come handler diretto (`onClick={capturePhoto}`):
// senza questo filtro il MouseEvent del click arriverebbe qui travestito da
// componente, e il file finirebbe archiviato sotto un pezzo inesistente.
const asComponent = (c) => (c && c.id ? c : null)

const photoWord = (n) => (n === 1 ? 'la foto' : `${n} foto`)

export function useMachineUpload(machine, onAttachments) {
  const { user } = useAuth()
  const toast = useToast()
  const haptic = useHaptic()
  const { compress, makeThumbnail } = useImageCompressor()
  const [busy, setBusy] = useState(false)

  // Un file, dall'originale all'allegato. Niente toast qui: li gestisce
  // `addFiles`, che sa quanti file sono in tutto.
  const storeFile = useCallback(async (file, { type, category, component }) => {
    let toUpload = file
    if (type === 'image') {
      const result = await compress(file)
      toUpload = result.file
    }

    // Il Math.random distingue due foto caricate nello stesso millisecondo
    // (la galleria ne consegna anche dieci insieme).
    const id = `${category}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const stamp = component ? `${machine.id}/${component.id}/${id}` : `${machine.id}/${id}`
    const url = await db.uploadFile('attachments', stamp, toUpload)

    // Miniatura: la griglia carica decine di riquadri insieme, e una
    // foto compressa pesa comunque centinaia di KB. Se fallisce, la
    // galleria usa l'originale.
    let thumbUrl = null
    if (type === 'image') {
      try {
        const thumb = await makeThumbnail(toUpload)
        if (thumb) thumbUrl = await db.uploadFile('attachments', `${stamp}-thumb`, thumb)
      } catch { /* opzionale */ }
    }

    return db.addMachineAttachment(machine.id, {
      url,
      thumb_url: thumbUrl,
      type,
      category,
      name: file.name || (type === 'pdf' ? 'Documento' : 'Foto dal campo'),
      // Il file resta della macchina — galleria, cartelle e biblioteca AI
      // lo vedono come prima. `component_id` dice solo sotto quale pezzo
      // è archiviato; il server verifica che il componente sia suo.
      component_id: component?.id || null,
      component_name: component?.name || null,
      // Serve solo al fallback demo mode: in supabase l'autore lo
      // mette il server, che è l'unico a sapere chi è loggato davvero.
      uploaded_by_name: user?.name || null,
    })
  }, [machine?.id, user?.name, compress, makeThumbnail])

  // Uno dopo l'altro, non in parallelo: sulla rete di stabilimento dieci
  // upload insieme finiscono tutti in timeout, e il compressore tiene in
  // memoria un'immagine piena alla volta. Se una foto non passa, le altre
  // vanno avanti e alla fine si dice quante mancano.
  const addFiles = useCallback(async (files, { type, category, component = null }) => {
    if (!files.length || !machine?.id) return
    setBusy(true)
    const total = files.length
    const what = type === 'pdf' ? 'il documento' : photoWord(total)
    const toastId = toast.loading(`Carico ${what}…`)
    let done = 0
    let lastError = null

    for (const file of files) {
      if (total > 1) toast.loading(`Carico la foto ${done + 1} di ${total}…`, { id: toastId })
      try {
        const next = await storeFile(file, { type, category, component })
        // Ogni RPC restituisce la lista intera: la galleria si riempie
        // mentre il resto è ancora in viaggio.
        onAttachments?.(next)
        done++
      } catch (e) {
        lastError = e
      }
    }

    toast.dismiss(toastId)
    if (done > 0) {
      haptic.success()
      const label = type === 'pdf'
        ? 'Documento'
        : (done === 1 ? 'Foto' : `${done} foto`)
      toast.success(component
        ? `${label} su ${component.name}`
        : type === 'pdf'
          ? 'Documento caricato'
          : `${label} ${done === 1 ? 'aggiunta' : 'aggiunte'} alla macchina`)
    }
    if (lastError) {
      const failed = total - done
      const prefix = total === 1 ? 'Errore' : `${failed} su ${total} non caricat${failed === 1 ? 'a' : 'e'}`
      toast.error(`${prefix}: ${lastError.message || 'riprova'}`)
    }

    // I PDF entrano nella biblioteca AI della macchina. In sottofondo:
    // chi è davanti all'impianto non deve aspettare l'indicizzazione.
    if (type === 'pdf' && done > 0) {
      db.queueMachineReindex(machine.id).catch(e =>
        console.warn('[useMachineUpload] reindex fallito:', e.message))
    }
    setBusy(false)
  }, [machine?.id, storeFile, onAttachments, toast, haptic])

  // `component` è opzionale ovunque: senza, il file è della macchina —
  // che resta il caso normale.
  const capturePhoto = useCallback(async (component = null) => {
    haptic.light()
    const files = await pickFiles('image/*', { camera: true })
    await addFiles(files.slice(0, 1), { type: 'image', category: 'foto', component: asComponent(component) })
  }, [addFiles, haptic])

  const uploadPhotos = useCallback(async (component = null) => {
    haptic.light()
    const files = await pickFiles('image/*', { multiple: true })
    const images = files.filter(isImageFile)
    if (images.length < files.length) {
      toast.error(images.length
        ? `Saltati ${files.length - images.length} file che non sono foto`
        : 'Scegli delle foto: per i PDF usa una cartella documenti')
    }
    await addFiles(images, { type: 'image', category: 'foto', component: asComponent(component) })
  }, [addFiles, haptic, toast])

  const uploadDocument = useCallback(async (category, component = null) => {
    if (category === 'foto') return uploadPhotos(component)
    haptic.light()
    const [file] = await pickFiles('application/pdf,image/*')
    if (!file) return
    const isPdf = isPdfFile(file)
    if (!isPdf && !isImageFile(file)) {
      toast.error('Formato non supportato: carica un PDF o una foto')
      return
    }
    await addFiles([file], { type: isPdf ? 'pdf' : 'image', category, component: asComponent(component) })
  }, [addFiles, uploadPhotos, haptic, toast])

  return { capturePhoto, uploadPhotos, uploadDocument, busy }
}
