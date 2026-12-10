/**
 * useClosureContext — quello che serve per decidere se una chiusura chiede
 * una riga di analisi in più (lib/closureCodes.js, analysisRequirement).
 *
 * Due letture sole, all'apertura del modulo di chiusura: la macchina (per
 * la criticità) e le sue chiusure degli ultimi REPEAT_WINDOW_DAYS giorni
 * con la causa a pulsante (per riconoscere lo stesso guasto che si ripete).
 * Se una lettura fallisce (rete, migration 074 non ancora eseguita) il
 * modulo funziona lo stesso: semplicemente non chiede l'analisi.
 *
 * Uso:
 *   const ctx = useClosureContext({ machineId, machine })
 *   const repeat = findRepeatedFailure({ reportId, causeCode, componentId, recentClosures: ctx.recentClosures })
 *   const analysis = analysisRequirement({ machine: ctx.machine, repeat })
 *
 * `machine`: se chi chiama ha già la riga della macchina, non la rilegge.
 */
import { useEffect, useState } from 'react'
import { db } from '../lib/supabase'
import { REPEAT_WINDOW_DAYS } from '../lib/closureCodes'

export function useClosureContext({ machineId = null, machine = null } = {}) {
  const [loaded, setLoaded] = useState({ key: null, machine: null, recentClosures: [] })
  const key = machineId || null

  useEffect(() => {
    if (!key) return
    let cancelled = false
    ;(async () => {
      const [m, closures] = await Promise.all([
        machine ? Promise.resolve(machine) : db.getMachine(key).catch(() => null),
        db.getRecentMachineClosures(key, REPEAT_WINDOW_DAYS).catch(e => {
          console.warn('[useClosureContext] chiusure recenti non lette:', e?.message)
          return []
        }),
      ])
      if (!cancelled) setLoaded({ key, machine: m, recentClosures: closures || [] })
    })()
    return () => { cancelled = true }
    // `machine` è solo una scorciatoia per non rileggere: non deve far
    // ripartire la lettura a ogni render di chi chiama.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const fresh = loaded.key === key
  return {
    machine: machine || (fresh ? loaded.machine : null),
    recentClosures: fresh ? loaded.recentClosures : [],
  }
}
