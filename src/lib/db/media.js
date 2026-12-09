// Galleria media per macchinario.
//
// Le foto e i video di una macchina nascono sparsi: allegati alla
// segnalazione, mandati in chat, agganciati a un log di manutenzione o a
// un intervento. Il collegamento alla macchina c'è già in tutte e quattro
// le sorgenti — qui le uniamo in un unico feed cronologico.
//
// In supabase mode il lavoro lo fa la RPC `get_machine_media` (migration
// 060): quattro tabelle in una query sola, per non ricadere nel pattern
// N+1. In demo mode replichiamo la stessa logica su localStorage, dove
// però i log di manutenzione non esistono (nessuno store).

import { supabase } from './_client'
import { KEYS, getStore, setStore } from './_demoStore'

// Ripiego per un database senza la 073: rilegge l'elenco dei file
// subito prima di scrivere, invece di usare quello sullo schermo. Lascia
// una finestra di pochi millisecondi, non di minuti.
async function editAttachmentsNow(machineId, edit) {
  const { data: row, error } = await supabase.from('machines')
    .select('attachments').eq('id', machineId).single()
  if (error) throw error
  const next = edit(row?.attachments || [])
  const { data, error: upErr } = await supabase.from('machines')
    .update({ attachments: next }).eq('id', machineId).select('attachments').maybeSingle()
  if (upErr) throw upErr
  if (!data) throw new Error('Permessi insufficienti: i file della macchina li modificano tecnici e admin')
  return data.attachments || []
}

function editDemoAttachments(machineId, edit) {
  const list = getStore(KEYS.machines)
  const idx = list.findIndex(m => m.id === machineId)
  if (idx === -1) throw new Error('Macchinario non trovato')
  const next = edit(list[idx].attachments || [])
  list[idx] = { ...list[idx], attachments: next }
  setStore(KEYS.machines, list)
  return next
}

// Solo foto e video: la galleria è visiva, i vocali restano in chat.
const VISUAL_TYPES = ['photo', 'image', 'video']

function normalizeType(type) {
  return String(type || 'photo').toLowerCase() === 'video' ? 'video' : 'photo'
}

// Un media grezzo (dalla colonna jsonb) + il contesto della sua sorgente
// → riga normalizzata di galleria.
function toGalleryItem(raw, context) {
  return {
    url: raw.url,
    thumb_url: raw.thumb_url || null,
    type: normalizeType(raw.type),
    name: raw.name || null,
    ...context,
  }
}

// Stessa foto rilanciata in più punti: teniamo l'occorrenza più vecchia,
// che è quella originale. Ordina per data decrescente.
function dedupeAndSort(items) {
  const byUrl = new Map()
  for (const item of items) {
    if (!item.url) continue
    const seen = byUrl.get(item.url)
    if (!seen || new Date(item.taken_at) < new Date(seen.taken_at)) byUrl.set(item.url, item)
  }
  return [...byUrl.values()].sort((a, b) => new Date(b.taken_at) - new Date(a.taken_at))
}

export const media = {
  // machineName serve solo in fallback: le segnalazioni vecchie hanno lo
  // snapshot testuale `machine` ma non la FK machine_id.
  async getMachineMedia(machineId, { limit = 60, offset = 0, machineName = null } = {}) {
    if (!machineId) return []

    if (supabase) {
      const { data, error } = await supabase.rpc('get_machine_media', {
        _machine_id: machineId,
        _limit: limit,
        _offset: offset,
      })
      if (error) {
        // Migration 060 non ancora applicata: la galleria resta vuota
        // invece di rompere la scheda macchina.
        console.warn('[ManuTech] get_machine_media non disponibile:', error.message)
        return []
      }
      return (data || []).map(row => ({
        url: row.url,
        thumb_url: row.thumb_url || null,
        type: normalizeType(row.media_type),
        name: row.name || null,
        taken_at: row.taken_at,
        source: row.source,
        source_id: row.source_id,
        source_label: row.source_label,
        author_name: row.author_name,
      }))
    }

    // ── Demo mode ──
    const reports = getStore(KEYS.reports)
    const interventions = getStore(KEYS.interventions)
    const items = []

    const belongsToMachine = (r) =>
      r.machine_id === machineId || (!r.machine_id && machineName && r.machine === machineName)

    for (const r of reports) {
      if (!belongsToMachine(r)) continue
      const label = r.display_id || r.title
      for (const m of (r.media || [])) {
        if (!VISUAL_TYPES.includes(String(m.type).toLowerCase())) continue
        items.push(toGalleryItem(m, {
          taken_at: r.created_at,
          source: 'segnalazione',
          source_id: r.id,
          source_label: label,
          author_name: r.created_by_name,
        }))
      }
      for (const c of (r.comments || [])) {
        if (c.deleted_at) continue
        for (const m of (c.media || [])) {
          if (!VISUAL_TYPES.includes(String(m.type).toLowerCase())) continue
          items.push(toGalleryItem(m, {
            taken_at: c.created_at,
            source: 'chat',
            source_id: r.id,
            source_label: label,
            author_name: c.user_name,
          }))
        }
      }
    }

    for (const i of interventions) {
      if (i.machine_id !== machineId) continue
      for (const m of (i.media || [])) {
        if (!VISUAL_TYPES.includes(String(m.type).toLowerCase())) continue
        items.push(toGalleryItem(m, {
          taken_at: i.actual_end_at || i.scheduled_start_at || i.created_at,
          source: 'intervento',
          source_id: i.id,
          source_label: i.title,
          author_name: i.assigned_to_name || i.created_by_name,
        }))
      }
    }

    return dedupeAndSort(items).slice(offset, offset + limit)
  },

  // Aggiunge un allegato alla macchina: la foto appena scattata davanti
  // all'impianto, o il PDF che il fornitore ha appena lasciato.
  //
  // Via RPC (migration 061) per lo stesso motivo del toggle qui sotto:
  // `machines_update` è admin-only, ma chi ha in mano la macchina è
  // l'operatore. Autore e data li mette il server.
  // Ritorna la lista attachments aggiornata.
  async addMachineAttachment(machineId, attachment) {
    if (supabase) {
      const { data, error } = await supabase.rpc('add_machine_attachment', {
        _machine_id: machineId,
        _attachment: {
          url: attachment.url,
          thumb_url: attachment.thumb_url || null,
          type: attachment.type,
          category: attachment.category,
          name: attachment.name,
          // Opzionale: archivia il file sotto un componente della
          // macchina. Il server verifica che sia davvero suo.
          component_id: attachment.component_id || null,
        },
      })
      if (error) throw error
      return data || []
    }

    const list = getStore(KEYS.machines)
    const idx = list.findIndex(m => m.id === machineId)
    if (idx === -1) throw new Error('Macchinario non trovato')
    const attachments = list[idx].attachments || []
    if (attachments.some(a => a.url === attachment.url)) return attachments

    const next = [...attachments, {
      type: attachment.type,
      category: attachment.category,
      name: attachment.name,
      url: attachment.url,
      thumb_url: attachment.thumb_url || null,
      uploaded_at: new Date().toISOString(),
      uploaded_by_name: attachment.uploaded_by_name || null,
      uploaded_from: 'campo',
      ...(attachment.component_id ? {
        component_id: attachment.component_id,
        component_name: attachment.component_name || null,
      } : {}),
    }]
    list[idx] = { ...list[idx], attachments: next }
    setStore(KEYS.machines, list)
    return next
  },

  // Le foto del pezzo scattate in chiusura entrano anche nella galleria
  // della macchina, archiviate sotto il pezzo se il ticket ne nomina uno:
  // chi apre la scheda del componente le trova senza cercare il ticket.
  // Best effort, una alla volta: una foto che non passa non blocca le altre.
  async addClosurePhotosToMachine(machineId, photos, { componentId = null, componentName = null, label = '', uploadedByName = null } = {}) {
    if (!machineId || !photos?.length) return
    for (const p of photos) {
      try {
        await media.addMachineAttachment(machineId, {
          url: p.url,
          thumb_url: p.thumb_url || null,
          type: 'image',
          category: 'foto',
          name: label ? `Pezzo in chiusura · ${label}` : 'Pezzo in chiusura',
          component_id: componentId,
          component_name: componentName,
          uploaded_by_name: uploadedByName,
        })
      } catch (e) {
        console.warn('[ManuTech] addClosurePhotosToMachine:', e?.message)
      }
    }
  },

  // Il foglio d'intervento entra anche nella cartella "Ditta Esterna"
  // della macchina, sotto il pezzo se il ticket ne nomina uno: un file solo,
  // due posti, come le foto del pezzo. Chi apre la macchina tra un anno lo
  // trova senza sapere da quale ticket è arrivato, e il PDF entra nella
  // biblioteca dell'assistente al prossimo reindex. Le fatture no: sono
  // amministrazione, restano sul ticket.
  // Best effort, uno alla volta. Ritorna quanti ne sono entrati.
  async addClosureDocsToMachine(machineId, docs, { componentId = null, componentName = null, label = '', uploadedByName = null } = {}) {
    const sheets = (docs || []).filter(d => d.kind === 'foglio')
    if (!machineId || !sheets.length) return 0
    let added = 0
    for (const d of sheets) {
      try {
        await media.addMachineAttachment(machineId, {
          url: d.url,
          type: d.type === 'pdf' ? 'pdf' : 'image',
          category: 'intervento_esterno',
          name: label ? `Foglio d'intervento · ${label}` : "Foglio d'intervento",
          component_id: componentId,
          component_name: componentName,
          uploaded_by_name: uploadedByName,
        })
        added++
      } catch (e) {
        console.warn('[ManuTech] addClosureDocsToMachine:', e?.message)
      }
    }
    return added
  },

  // Promuove (o rimuove) una foto nella galleria curata della macchina,
  // cioè in machines.attachments categoria 'foto' — la stessa cartella
  // che il tab Documentazione mostra già.
  //
  // Via RPC perché machines_update è admin-only, ma chi riconosce la foto
  // che vale è il tecnico davanti alla macchina.
  // Ritorna la lista attachments aggiornata.
  async toggleMachineMediaFeature(machineId, item) {
    if (supabase) {
      const { data, error } = await supabase.rpc('toggle_machine_media_feature', {
        _machine_id: machineId,
        _media: {
          url: item.url,
          thumb_url: item.thumb_url || null,
          type: item.type,
          name: item.name,
          taken_at: item.taken_at,
          source: item.source,
          source_id: item.source_id,
          source_label: item.source_label,
          author_name: item.author_name,
        },
      })
      if (error) throw error
      return data || []
    }

    const list = getStore(KEYS.machines)
    const idx = list.findIndex(m => m.id === machineId)
    if (idx === -1) throw new Error('Macchinario non trovato')
    const attachments = list[idx].attachments || []
    const existing = attachments.find(a => a.url === item.url)

    let next
    if (existing) {
      // I documenti caricati a mano non si rimuovono da qui.
      if (!existing.promoted_from) return attachments
      next = attachments.filter(a => a.url !== item.url)
    } else {
      next = [...attachments, {
        type: item.type === 'video' ? 'video' : 'image',
        category: 'foto',
        name: item.name || 'Foto dalla galleria',
        url: item.url,
        thumb_url: item.thumb_url || null,
        uploaded_at: item.taken_at || new Date().toISOString(),
        uploaded_by_name: item.author_name || null,
        promoted_from: { source: item.source, id: item.source_id, label: item.source_label },
        promoted_at: new Date().toISOString(),
      }]
    }

    list[idx] = { ...list[idx], attachments: next }
    setStore(KEYS.machines, list)
    return next
  },

  // Stella, cartella o nome di un file della macchina (migration 073).
  // `changes` porta solo le chiavi da cambiare: { is_favorite, category, name }.
  // Il server cambia solo il file con quell'URL, partendo dall'elenco del
  // momento: una foto arrivata dal telefono intanto non si perde.
  // Ritorna la lista attachments aggiornata.
  async updateMachineAttachment(machineId, url, changes) {
    if (supabase) {
      const { data, error } = await supabase.rpc('update_machine_attachment', {
        _machine_id: machineId, _url: url, _changes: changes,
      })
      if (!error) return data || []
      if (error.code !== 'PGRST202') throw error
      // Prima della 073: stessa modifica, sull'elenco riletto adesso.
      return editAttachmentsNow(machineId, list => list.map(a => (a.url === url ? { ...a, ...changes } : a)))
    }
    return editDemoAttachments(machineId, list => list.map(a => (a.url === url ? { ...a, ...changes } : a)))
  },

  // Toglie un file dalla scheda della macchina (migration 073). Il file
  // resta nell'archivio: può stare anche in un ticket, una chat o un
  // intervento. Ritorna la lista attachments aggiornata.
  async removeMachineAttachment(machineId, url) {
    if (supabase) {
      const { data, error } = await supabase.rpc('remove_machine_attachment', {
        _machine_id: machineId, _url: url,
      })
      if (!error) return data || []
      if (error.code !== 'PGRST202') throw error
      return editAttachmentsNow(machineId, list => list.filter(a => a.url !== url))
    }
    return editDemoAttachments(machineId, list => list.filter(a => a.url !== url))
  },

  // Archivia un file già caricato sotto un componente della macchina,
  // o lo riporta alla macchina (`componentId` null).
  //
  // Sposta un'etichetta, non un file: l'URL non cambia, quindi la
  // galleria, le cartelle documentali e l'indice AI non se ne accorgono.
  // Ritorna la lista attachments aggiornata.
  async setMachineAttachmentComponent(machineId, url, componentId, componentName = null) {
    if (supabase) {
      const { data, error } = await supabase.rpc('set_machine_attachment_component', {
        _machine_id: machineId,
        _url: url,
        _component_id: componentId || null,
      })
      if (error) throw error
      return data || []
    }

    const list = getStore(KEYS.machines)
    const idx = list.findIndex(m => m.id === machineId)
    if (idx === -1) throw new Error('Macchinario non trovato')

    const next = (list[idx].attachments || []).map(a => {
      if (a.url !== url) return a
      const { component_id, component_name, ...rest } = a  // eslint-disable-line no-unused-vars
      return componentId
        ? { ...rest, component_id: componentId, component_name: componentName || null }
        : rest
    })

    list[idx] = { ...list[idx], attachments: next }
    setStore(KEYS.machines, list)
    return next
  },
}
