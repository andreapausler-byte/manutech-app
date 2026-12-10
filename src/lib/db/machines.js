import { supabase, getMyOrgId } from './_client'
import { KEYS, getStore, setStore } from './_demoStore'
import { sortMachines } from '../machineOrder'

// Demo mode: quello che in Supabase fanno i trigger della migration 062 —
// tenere allineate le etichette `component_name` sugli allegati quando un
// componente viene rinominato, e toglierle quando viene cancellato. I file
// restano sulla macchina in entrambi i casi.
function retagDemoAttachments(componentId, name) {
  const list = getStore(KEYS.machines)
  let touched = false
  const next = list.map(m => {
    if (!Array.isArray(m.attachments)) return m
    let changed = false
    const attachments = m.attachments.map(a => {
      if (a.component_id !== componentId) return a
      changed = true
      if (name) return { ...a, component_name: name }
      const { component_id, component_name, ...rest } = a  // eslint-disable-line no-unused-vars
      return rest
    })
    if (!changed) return m
    touched = true
    return { ...m, attachments }
  })
  if (touched) setStore(KEYS.machines, next)
}

// Migration 071: anagrafica dal campo (tecnici che creano macchine e
// componenti, gruppi → pezzi, dati di targa, "da rivedere").
export const MIGRATION_071 = 'Per aggiornare macchine e componenti dal telefono va eseguita la migration 071 sul database (docs/MIGRATION-071.md)'

// Colonna o funzione che il server non conosce ancora: la 071 non c'è.
// PGRST204 = colonna sconosciuta, PGRST202 = funzione (o firma) sconosciuta,
// 42703 = colonna inesistente detta da Postgres.
function needs071(error) {
  return ['PGRST204', 'PGRST202', '42703'].includes(error?.code)
}

// Demo: chi sta scrivendo. In Supabase lo sa il trigger della 071.
function demoAuthor() {
  try {
    const u = JSON.parse(localStorage.getItem(KEYS.session) || 'null')
    return u ? { id: u.id, name: u.name, role: u.role } : null
  } catch { return null }
}

// Demo: lo stesso timbro che in Supabase mette `stamp_registry_author`.
// Creato da un admin = già rivisto; da un tecnico = da rivedere.
function demoStamp() {
  const me = demoAuthor()
  const now = new Date().toISOString()
  return {
    created_at: now,
    created_by: me?.id || null,
    created_by_name: me?.name || null,
    reviewed_at: !me || me.role === 'admin' ? now : null,
    reviewed_by: me?.role === 'admin' ? me.id : null,
  }
}

export const machines = {
  async getMachines() {
    if (supabase) {
      const { data, error } = await supabase.from('machines').select('*').order('sort_order', { ascending: true }).order('name')
      if (error) throw error
      // Le serie numerate (FV 1 … FV 35) una dopo l'altra: lib/machineOrder.js
      return sortMachines(data)
    }
    return sortMachines(getStore(KEYS.machines))
  },

  // Rilegge una singola macchina. Serve dove il server può aver cambiato la
  // riga senza passare dal client: i trigger della 062 riscrivono
  // `attachments` quando un componente viene rinominato o cancellato.
  async getMachine(id) {
    if (supabase) {
      const { data, error } = await supabase.from('machines').select('*').eq('id', id).single()
      if (error) throw error
      return data
    }
    return getStore(KEYS.machines).find(m => m.id === id) || null
  },

  async createMachine(machine) {
    if (supabase) {
      const { data, error } = await supabase.from('machines').insert(machine).select().single()
      if (error) throw needs071(error) ? new Error(MIGRATION_071) : error
      return data
    }
    const list = getStore(KEYS.machines)
    const newMachine = { ...machine, id: `mac-${Date.now()}`, ...demoStamp() }
    list.push(newMachine)
    setStore(KEYS.machines, list)
    return newMachine
  },

  async updateMachine(id, updates) {
    if (supabase) {
      const { data, error } = await supabase.from('machines').update(updates).eq('id', id).select().maybeSingle()
      if (error) throw needs071(error) ? new Error(MIGRATION_071) : error
      // RLS (071): nessuna riga = ruolo che non può modificare.
      if (!data) throw new Error('Permessi insufficienti: le schede macchina le modificano tecnici e admin')
      return data
    }
    const list = getStore(KEYS.machines)
    const idx = list.findIndex(m => m.id === id)
    if (idx === -1) throw new Error('Macchinario non trovato')
    list[idx] = { ...list[idx], ...updates }
    setStore(KEYS.machines, list)
    return list[idx]
  },

  async deleteMachine(id) {
    if (supabase) {
      const { error } = await supabase.from('machines').delete().eq('id', id)
      if (error) throw error
      return
    }
    const list = getStore(KEYS.machines).filter(m => m.id !== id)
    setStore(KEYS.machines, list)
  },

  // ─── DA RIVEDERE (071) ───
  // Quello che i tecnici hanno creato dal campo e un admin non ha ancora
  // guardato. Senza la 071 la colonna non c'è: lista vuota, non un errore.
  async getRegistryToReview() {
    if (supabase) {
      const [m, c] = await Promise.all([
        supabase.from('machines').select('id, name, department, area_id, created_by_name, created_at')
          .is('reviewed_at', null).order('created_at', { ascending: false }),
        supabase.from('machine_components').select('id, name, machine_id, parent_id, created_by_name, created_at, machine:machines(id, name)')
          .is('reviewed_at', null).order('created_at', { ascending: false }),
      ])
      const error = m.error || c.error
      if (error) {
        if (needs071(error)) return { machines: [], components: [] }
        throw error
      }
      return { machines: m.data || [], components: c.data || [] }
    }
    const list = getStore(KEYS.machines)
    const byId = Object.fromEntries(list.map(x => [x.id, x]))
    return {
      machines: list.filter(x => x.created_by && !x.reviewed_at),
      components: getStore('manutech_components')
        .filter(x => x.created_by && !x.reviewed_at)
        .map(x => ({ ...x, machine: byId[x.machine_id] ? { id: x.machine_id, name: byId[x.machine_id].name } : null })),
    }
  },

  // Solo admin: il trigger della 071 ignora `reviewed_at` scritto da altri.
  async markReviewed(kind, id) {
    const table = kind === 'component' ? 'machine_components' : 'machines'
    const reviewed_at = new Date().toISOString()
    if (supabase) {
      const { data, error } = await supabase.from(table).update({ reviewed_at }).eq('id', id).select().maybeSingle()
      if (error) throw needs071(error) ? new Error(MIGRATION_071) : error
      return data
    }
    const key = kind === 'component' ? 'manutech_components' : KEYS.machines
    const items = getStore(key)
    const idx = items.findIndex(x => x.id === id)
    if (idx === -1) return null
    items[idx] = { ...items[idx], reviewed_at, reviewed_by: demoAuthor()?.id || null }
    setStore(key, items)
    return items[idx]
  },

  // Aggiorna l'ordine di tutti i macchinari (drag & drop catena)
  async reorderMachines(orderedIds) {
    if (supabase) {
      const results = await Promise.all(
        orderedIds.map((id, i) =>
          supabase.from('machines').update({ sort_order: i + 1 }).eq('id', id)
        )
      )
      const failed = results.find(r => r.error)
      if (failed) throw failed.error
      return
    }
    const list = getStore(KEYS.machines)
    orderedIds.forEach((id, i) => {
      const m = list.find(m => m.id === id)
      if (m) m.sort_order = i + 1
    })
    setStore(KEYS.machines, list)
  },

  // Mappa impianto: sposta il punto di una macchina (`point` = [x, y] in mm,
  // coordinate DWG) o, senza `point`, conferma quello che c'è. Passa da RPC
  // (migration 069) perché machines_update è admin-only e i tecnici devono
  // poter correggere le stime. Torna il nuovo `map_position`.
  async setMachineMapPosition(id, point = null, user = null) {
    if (supabase) {
      const { data, error } = await supabase.rpc('set_machine_map_position', {
        _machine_id: id,
        _x: point ? point[0] : null,
        _y: point ? point[1] : null,
      })
      if (error) {
        // Funzione che non c'è (PostgREST la cerca nella cache dello schema)
        if (error.code === 'PGRST202' || error.code === '42883') {
          throw new Error('Per salvare le posizioni sulla mappa va eseguita la migration 069')
        }
        throw error
      }
      return data
    }
    const list = getStore(KEYS.machines)
    const idx = list.findIndex(m => m.id === id)
    if (idx === -1) throw new Error('Macchinario non trovato')
    const old = list[idx].map_position || null
    if (!point && (old?.x == null || old?.y == null)) throw new Error('La macchina non è ancora sulla mappa')
    const next = {
      ...(old || {}),
      ...(point ? { x: Math.round(point[0]), y: Math.round(point[1]), basis: 'Posizionata a mano sulla mappa' } : {}),
      conf: 'confermata',
      updated_at: new Date().toISOString(),
      updated_by: user?.id || null,
      updated_by_name: user?.name || null,
    }
    list[idx] = { ...list[idx], map_position: next }
    setStore(KEYS.machines, list)
    return next
  },

  // ─── AREAS ───
  async getAreas() {
    if (supabase) {
      const { data, error } = await supabase.from('areas')
        .select('*').order('sort_order').order('name')
      if (error) throw error
      return data || []
    }
    return getStore('manutech_areas').sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
  },

  async createArea(area) {
    if (supabase) {
      const insertData = { ...area, org_id: await getMyOrgId() }
      const { data, error } = await supabase.from('areas').insert(insertData).select().single()
      if (error) throw error
      return data
    }
    const items = getStore('manutech_areas')
    const newItem = { ...area, id: `area-${Date.now()}`, created_at: new Date().toISOString() }
    items.push(newItem)
    setStore('manutech_areas', items)
    return newItem
  },

  async updateArea(id, updates) {
    if (supabase) {
      const { data, error } = await supabase.from('areas')
        .update({ ...updates, updated_at: new Date().toISOString() }).eq('id', id).select().single()
      if (error) throw error
      return data
    }
    const items = getStore('manutech_areas')
    const idx = items.findIndex(a => a.id === id)
    if (idx === -1) throw new Error('Area non trovata')
    items[idx] = { ...items[idx], ...updates, updated_at: new Date().toISOString() }
    setStore('manutech_areas', items)
    return items[idx]
  },

  async deleteArea(id) {
    if (supabase) {
      const { error } = await supabase.from('areas').delete().eq('id', id)
      if (error) throw error
      return
    }
    const items = getStore('manutech_areas').filter(a => a.id !== id)
    setStore('manutech_areas', items)
  },

  // ─── MACHINE COMPONENTS ───
  // Nomi, marchi e modelli dei componenti di tutta l'org: i termini che la
  // trascrizione vocale deve riconoscere (lib/transcription.js).
  async getComponentVocabulary() {
    let rows
    if (supabase) {
      const { data, error } = await supabase.from('machine_components')
        .select('name, manufacturer, model').limit(2000)
      if (error) throw error
      rows = data || []
    } else {
      rows = getStore('manutech_components')
    }
    const terms = new Set()
    for (const c of rows) {
      for (const v of [c?.name, c?.manufacturer, c?.model]) {
        if (typeof v === 'string' && v.trim()) terms.add(v.trim())
      }
    }
    return [...terms]
  },

  async getMachineComponents(machineId) {
    if (supabase) {
      const { data, error } = await supabase.from('machine_components')
        .select('*').eq('machine_id', machineId).order('sort_order').order('name')
      if (error) throw error
      return data || []
    }
    return getStore('manutech_components').filter(c => c.machine_id === machineId)
  },

  // Passa dalla RPC: dalla 071 la può chiamare anche il tecnico, e può
  // mettere il pezzo dentro un gruppo (`parent_id`, due livelli al massimo:
  // lo controlla un trigger e il suo messaggio arriva così com'è).
  async createMachineComponent(component) {
    if (supabase) {
      const args = {
        _machine_id: component.machine_id,
        _name: component.name,
        _type: component.type || null,
        _serial_number: component.serial_number || null,
        _manufacturer: component.manufacturer || null,
        _model: component.model || null,
        _year: component.year || null,
        _notes: component.notes || null,
      }
      // Solo se servono: senza, la chiamata funziona anche prima della 071.
      if (component.parent_id) args._parent_id = component.parent_id
      if (component.nameplate) args._nameplate = component.nameplate
      const { data: rpcData, error: rpcError } = await supabase.rpc('create_machine_component', args)
      if (!rpcError && rpcData) return rpcData
      if (rpcError?.code === 'PGRST202' && (args._parent_id || args._nameplate)) throw new Error(MIGRATION_071)
      // Prima della 071 la RPC risponde così a un tecnico
      if (rpcError && /Solo admin/i.test(rpcError.message || '')) throw new Error(MIGRATION_071)
      if (rpcError && rpcError.code !== 'PGRST202') throw rpcError
      if (rpcError) console.warn('[ManuTech] RPC fallback:', rpcError.message)
      const insertData = { ...component, org_id: await getMyOrgId() }
      const { data, error } = await supabase.from('machine_components').insert(insertData).select().single()
      if (error) throw needs071(error) ? new Error(MIGRATION_071) : error
      return data
    }
    const items = getStore('manutech_components')
    // Demo: le stesse regole del trigger `check_component_parent`.
    if (component.parent_id) {
      const parent = items.find(c => c.id === component.parent_id)
      if (!parent || parent.machine_id !== component.machine_id) throw new Error('Gruppo non trovato')
      if (parent.parent_id) throw new Error(`Massimo due livelli: «${parent.name}» è già un pezzo dentro un gruppo`)
    }
    const siblings = items.filter(c => c.machine_id === component.machine_id && (c.parent_id || null) === (component.parent_id || null))
    const newItem = {
      ...component,
      parent_id: component.parent_id || null,
      id: `comp-${Date.now()}`,
      sort_order: siblings.reduce((max, c) => Math.max(max, c.sort_order || 0), 0) + 1,
      ...demoStamp(),
    }
    items.push(newItem)
    setStore('manutech_components', items)
    return newItem
  },

  async updateMachineComponent(id, updates) {
    if (supabase) {
      const { data, error } = await supabase.from('machine_components')
        .update({ ...updates, updated_at: new Date().toISOString() }).eq('id', id).select().maybeSingle()
      if (error) throw needs071(error) ? new Error(MIGRATION_071) : error
      // RLS: prima della 071 i componenti li modifica solo l'admin.
      if (!data) throw new Error(MIGRATION_071)
      return data
    }
    const items = getStore('manutech_components')
    const idx = items.findIndex(c => c.id === id)
    if (idx === -1) throw new Error('Componente non trovato')
    items[idx] = { ...items[idx], ...updates, updated_at: new Date().toISOString() }
    setStore('manutech_components', items)
    if (updates.name) retagDemoAttachments(id, updates.name)
    return items[idx]
  },

  async deleteMachineComponent(id) {
    if (supabase) {
      // I file archiviati sotto il componente non spariscono con lui: un
      // trigger (migration 062) toglie l'etichetta e li lascia alla macchina.
      const { error } = await supabase.from('machine_components').delete().eq('id', id)
      if (error) throw error
      return
    }
    // Come ON DELETE SET NULL: i pezzi del gruppo risalgono alla macchina.
    const items = getStore('manutech_components')
      .filter(c => c.id !== id)
      .map(c => (c.parent_id === id ? { ...c, parent_id: null } : c))
    setStore('manutech_components', items)
    retagDemoAttachments(id, null)
  },
}
