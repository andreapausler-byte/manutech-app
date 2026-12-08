import { supabase, supabaseUrl, supabaseAnonKey, getMyOrgId } from './_client'
import { KEYS, getStore, setStore } from './_demoStore'

// Un intervento letto da solo porta con sé macchina, pezzo, piano e
// segnalazione d'origine: la scheda di dettaglio li mostra senza altre query.
const LOG_SELECT = '*, machine:machines(id, name, department), component:machine_components(id, name, type), plan:maintenance_plans(id, name, frequency_days), report:reports(id, title, display_id)'

const MIGRATION_068 = 'Per salvare le note sugli interventi va eseguita la migration 068 sul database (docs/MIGRATION-068.md)'

const listOf = (v) => (Array.isArray(v) ? v : [])

// Note e cronologia si accodano a quelle della riga appena riletta.
function appendExtra(current, { notes = [], history = [] }) {
  const extra = current?.extra_data || {}
  return {
    ...extra,
    notes: [...listOf(extra.notes), ...notes],
    history: [...listOf(extra.history), ...history],
  }
}

// Rilegge la riga e scrive solo ciò che `merge` restituisce: due tecnici
// che aggiungono una nota insieme non si cancellano a vicenda (stesso
// schema di writeExtraData sulle segnalazioni). `merge` sa se la colonna
// extra_data esiste (migration 068): senza, le correzioni passano lo
// stesso e si perde solo la riga di cronologia. In demo non ci sono log
// salvati: si restituisce l'intervento aggiornato in memoria.
async function writeLog(log, merge) {
  if (supabase) {
    const { data: current, error: readError } = await supabase.from('maintenance_logs')
      .select('*').eq('id', log.id).single()
    if (readError) throw readError
    const patch = merge(current, { hasExtraData: 'extra_data' in current })
    const query = Object.keys(patch).length > 0
      ? supabase.from('maintenance_logs').update(patch).eq('id', log.id).select(LOG_SELECT).maybeSingle()
      : supabase.from('maintenance_logs').select(LOG_SELECT).eq('id', log.id).maybeSingle()
    const { data, error } = await query
    if (error) throw error
    if (!data) throw new Error('Permessi insufficienti: un intervento lo aggiornano tecnici e admin')
    return data
  }
  return { ...log, ...merge(log, { hasExtraData: true }) }
}

// Demo: piani e interventi restano nel localStorage, con pezzo e
// macchina accanto come li restituirebbe la select con join di Supabase.
const DEMO_PLANS = 'manutech_maintenance_plans'
const DEMO_LOGS = 'manutech_maintenance_logs'
function demoLogs(filter = () => true) {
  const comps = Object.fromEntries(getStore('manutech_components').map(c => [c.id, c]))
  return getStore(DEMO_LOGS)
    .filter(filter)
    .map(l => {
      const c = l.component_id ? comps[l.component_id] : null
      return { ...l, component: c ? { id: c.id, name: c.name, type: c.type } : null }
    })
    .sort((a, b) => new Date(b.performed_at) - new Date(a.performed_at))
}
function demoPlans(machineId) {
  const comps = Object.fromEntries(getStore('manutech_components').map(c => [c.id, c]))
  const machinesById = Object.fromEntries(getStore(KEYS.machines).map(m => [m.id, m]))
  return getStore(DEMO_PLANS)
    .filter(p => !machineId || p.machine_id === machineId)
    .map(p => {
      const c = p.component_id ? comps[p.component_id] : null
      const m = machinesById[p.machine_id]
      return {
        ...p,
        component: c ? { id: c.id, name: c.name, type: c.type } : null,
        machine: m ? { id: m.id, name: m.name, department: m.department } : null,
      }
    })
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
}

export const maintenance = {
  // ─── MAINTENANCE PLANS ───
  async getMaintenancePlans(machineId) {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_plans')
        .select('*, component:machine_components(id, name, type)')
        .eq('machine_id', machineId).order('name')
      if (error) throw error
      return data || []
    }
    return demoPlans(machineId)
  },

  async getAllMaintenancePlans() {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_plans')
        .select('*, component:machine_components(id, name, type)').order('name')
      if (error) throw error
      return data || []
    }
    return demoPlans()
  },

  // Piani con macchina inclusa (evita join client-side)
  async getAllMaintenancePlansWithMachine() {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_plans')
        .select('*, machine:machines(id, name, department), component:machine_components(id, name, type)')
        .order('name')
      if (error) throw error
      return data || []
    }
    return demoPlans()
  },

  // Ultimo log per ogni piano
  async getLastLogPerPlan() {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_logs')
        .select('*')
        .not('plan_id', 'is', null)
        .order('performed_at', { ascending: false })
      if (error) throw error
      const lastByPlan = {}
      for (const log of (data || [])) {
        if (!lastByPlan[log.plan_id]) lastByPlan[log.plan_id] = log
      }
      return lastByPlan
    }
    return {}
  },

  async getMaintenanceLogsPaginated(limit = 50, offset = 0) {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_logs')
        .select('*, machine:machines(id, name), component:machine_components(id, name)')
        .order('performed_at', { ascending: false })
        .range(offset, offset + limit - 1)
      if (error) throw error
      return data || []
    }
    return []
  },

  async createMaintenancePlan(plan) {
    if (supabase) {
      const { data: rpcData, error: rpcError } = await supabase.rpc('create_maintenance_plan', {
        _machine_id: plan.machine_id,
        _name: plan.name,
        _frequency_days: plan.frequency_days || 30,
        _assigned_to: plan.assigned_to || null,
        _assigned_to_name: plan.assigned_to_name || null,
        _instructions: plan.instructions || null,
        _component_id: plan.component_id || null,
      })
      if (!rpcError && rpcData) return rpcData
      if (rpcError) console.warn('[ManuTech] RPC create_maintenance_plan non disponibile, fallback insert diretto:', rpcError.message)
      const insertData = { ...plan }
      insertData.org_id = await getMyOrgId()
      const { data, error } = await supabase.from('maintenance_plans').insert(insertData).select().single()
      if (error) throw error
      return data
    }
    const created = { ...plan, id: `mp-${Date.now()}`, created_at: new Date().toISOString() }
    setStore(DEMO_PLANS, [...getStore(DEMO_PLANS), created])
    return created
  },

  async updateMaintenancePlan(id, updates) {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_plans').update(updates).eq('id', id).select().single()
      if (error) throw error
      return data
    }
    return { id, ...updates }
  },

  async deleteMaintenancePlan(id) {
    if (supabase) {
      const { error } = await supabase.from('maintenance_plans').delete().eq('id', id)
      if (error) throw error
    }
  },

  async takeMaintenancePlan(planId, userId, userName) {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_plans').update({
        current_status: 'in_corso',
        taken_by: userId,
        taken_by_name: userName,
        taken_at: new Date().toISOString(),
      }).eq('id', planId).select().single()
      if (error) throw error
      return data
    }
    return { id: planId, current_status: 'in_corso', taken_by: userId, taken_by_name: userName }
  },

  async completeMaintenancePlan(planId) {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_plans').update({
        current_status: 'completata',
      }).eq('id', planId).select().single()
      if (error) throw error
      return data
    }
    return { id: planId, current_status: 'completata' }
  },

  async resetMaintenancePlan(planId) {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_plans').update({
        current_status: 'da_eseguire',
        taken_by: null,
        taken_by_name: null,
        taken_at: null,
      }).eq('id', planId).select().single()
      if (error) throw error
      return data
    }
    return { id: planId, current_status: 'da_eseguire' }
  },

  async importMaintenancePlans(plans) {
    if (supabase) {
      const orgId = await getMyOrgId()
      const rows = plans.map(p => ({ ...p, org_id: p.org_id || orgId }))
      const { data, error } = await supabase.from('maintenance_plans').insert(rows).select()
      if (error) throw error
      return data || []
    }
    return plans.map(p => ({ ...p, id: `mp-${Date.now()}-${Math.random().toString(36).slice(2, 4)}` }))
  },

  // ─── MAINTENANCE LOGS ───
  async getMaintenanceLogs(machineId) {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_logs')
        .select('*, component:machine_components(id, name, type)')
        .eq('machine_id', machineId).order('performed_at', { ascending: false })
      if (error) throw error
      return data || []
    }
    return demoLogs(l => l.machine_id === machineId)
  },

  async getLastLogForPlan(planId) {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_logs').select('*')
        .eq('plan_id', planId).order('performed_at', { ascending: false }).limit(1).maybeSingle()
      if (error) throw error
      return data
    }
    return demoLogs(l => l.plan_id === planId)[0] || null
  },

  async getAllMaintenanceLogs() {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_logs').select('*')
        .order('performed_at', { ascending: false })
      if (error) throw error
      return data || []
    }
    return demoLogs()
  },

  async createMaintenanceLog(log) {
    if (supabase) {
      const rpcParams = {
        _machine_id: log.machine_id,
        _title: log.title,
        _plan_id: log.plan_id || null,
        _report_id: log.report_id || null,
        _component_id: log.component_id || null,
        _type: log.type || 'programmata',
        _description: log.description || null,
        _performed_by_name: log.performed_by_name || null,
        _duration_minutes: log.duration_minutes || null,
        _parts_replaced: log.parts_replaced || null,
        _performed_at: log.performed_at || new Date().toISOString(),
        _is_external: !!log.is_external,
        _contractor_name: log.contractor_name || null,
        _contractor_reference: log.contractor_reference || null,
        _media: Array.isArray(log.media) ? log.media : [],
      }
      const { data: rpcData, error: rpcError } = await supabase.rpc('create_maintenance_log', rpcParams)
      if (!rpcError && rpcData) return rpcData
      if (rpcError) console.warn('[ManuTech] RPC create_maintenance_log non disponibile, fallback insert diretto:', rpcError.message)
      let insertData = { ...log }
      if (!insertData.org_id) {
        insertData.org_id = await getMyOrgId()
      }
      const { data, error } = await supabase.from('maintenance_logs').insert(insertData).select().single()
      if (error) throw error
      return data
    }
    const created = {
      ...log, id: `ml-${Date.now()}`, created_at: new Date().toISOString(),
      performed_at: log.performed_at || new Date().toISOString(),
    }
    setStore(DEMO_LOGS, [...getStore(DEMO_LOGS), created])
    return created
  },

  // Riavvia l'indicizzazione knowledge-base via edge function `ingest-knowledge`.
  // In demo mode ritorna { ok: false, demo: true } senza throw.
  async queueMachineReindex(machineId) {
    if (!supabase || !machineId) return { ok: false, demo: true }
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) {
        return { ok: false, error: 'Sessione scaduta — rieffettua il login' }
      }

      const res = await fetch(`${supabaseUrl}/functions/v1/ingest-knowledge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
          'apikey': supabaseAnonKey,
        },
        body: JSON.stringify({ machine_id: machineId }),
      })

      let body = null
      let rawText = null
      try { rawText = await res.text() } catch { /* no body */ }
      if (rawText) {
        try { body = JSON.parse(rawText) } catch { body = null }
      }

      if (!res.ok) {
        const detail = body?.error || rawText || `HTTP ${res.status}`
        const msg = `[${res.status}] ${detail}`
        console.warn('[ManuTech] ingest-knowledge error:', msg)
        return { ok: false, error: msg, status: res.status }
      }
      if (body?.ok) {
        console.info('[ManuTech] knowledge base aggiornata:', body)
        return { ok: true, chunks: body.chunks ?? 0, ...body }
      }
      return { ok: false, error: body?.error || 'unknown error' }
    } catch (err) {
      console.warn('[ManuTech] queueMachineReindex throw:', err)
      return { ok: false, error: err.message || 'network error' }
    }
  },

  async getKnowledgeStats(machineId) {
    if (!supabase || !machineId) {
      return { chunks: 0, sources: 0, last_indexed_at: null }
    }
    try {
      const { data, error } = await supabase.rpc('get_knowledge_stats', { p_machine_id: machineId })
      if (error) {
        console.warn('[ManuTech] getKnowledgeStats error:', error.message)
        return { chunks: 0, sources: 0, last_indexed_at: null }
      }
      return data || { chunks: 0, sources: 0, last_indexed_at: null }
    } catch (err) {
      console.warn('[ManuTech] getKnowledgeStats throw:', err)
      return { chunks: 0, sources: 0, last_indexed_at: null }
    }
  },

  async updateMaintenanceLog(id, updates) {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_logs')
        .update(updates).eq('id', id).select().single()
      if (error) throw error
      return data
    }
    return { id, ...updates }
  },

  async getMaintenanceLog(id) {
    if (supabase) {
      const { data, error } = await supabase.from('maintenance_logs')
        .select(LOG_SELECT).eq('id', id).maybeSingle()
      if (error) throw error
      return data
    }
    return null
  },

  // Correggere un intervento registrato: i campi cambiano, in cronologia
  // resta il prima → dopo (`entry`, scritto da useMaintenanceLogEdit).
  async correctMaintenanceLog(log, fields, entry = null) {
    return writeLog(log, (current, { hasExtraData }) => ({
      ...fields,
      ...(hasExtraData && entry ? { extra_data: appendExtra(current, { history: [entry] }) } : {}),
    }))
  },

  // Aggiungere dopo una nota e/o foto e PDF. Gli allegati vanno in `media`
  // come quelli messi registrando (galleria e biblioteca li trovano già lì);
  // la nota in extra_data.notes, e senza la 068 non ha dove stare.
  async addToMaintenanceLog(log, { note = null, media = [], entry = null } = {}) {
    return writeLog(log, (current, { hasExtraData }) => {
      if (note && !hasExtraData) throw new Error(MIGRATION_068)
      const currentMedia = listOf(current.media)
      const known = new Set(currentMedia.map(m => m?.url))
      const fresh = media.filter(m => m?.url && !known.has(m.url))
      const patch = {}
      if (fresh.length) patch.media = [...currentMedia, ...fresh]
      if (hasExtraData && (note || entry)) {
        patch.extra_data = appendExtra(current, { notes: note ? [note] : [], history: entry ? [entry] : [] })
      }
      return patch
    })
  },

  // Togliere un allegato messo per sbaglio. Il file resta nello storage:
  // si toglie il riferimento, in cronologia resta che c'era.
  async removeMaintenanceLogMedia(log, url, entry = null) {
    return writeLog(log, (current, { hasExtraData }) => ({
      media: listOf(current.media).filter(m => m?.url !== url),
      ...(hasExtraData && entry ? { extra_data: appendExtra(current, { history: [entry] }) } : {}),
    }))
  },

  async deleteMaintenanceLog(id) {
    if (supabase) {
      const { error } = await supabase.from('maintenance_logs').delete().eq('id', id)
      if (error) throw error
    }
  },
}
