/**
 * Semaforo delle manutenzioni programmate.
 *
 * Un piano è in regola finché non arriva la sua frequenza. Rosso quando
 * è scaduto (o scade oggi), ambra nell'ultima settimana, verde altrimenti.
 * `status` è il gruppo: 'overdue' | 'warning' | 'ok'.
 *
 * I giorni si contano sul calendario italiano (v5.44), non a blocchi di
 * 24 ore dall'ora dell'ultimo intervento:
 *   scadenza = giorno dell'ultimo intervento (o della creazione) + N giorni
 *   giorni mancanti = scadenza - oggi   (0 = scade oggi, < 0 = scaduta)
 * Lo stesso calcolo lo fanno il database (plan_days_left, migration 072),
 * il server MCP e il riepilogo settimanale (supabase/functions/_shared/planDue.ts).
 * Dashboard, scheda macchina e notifiche usano tutte queste funzioni.
 */

const DAY_MS = 24 * 60 * 60 * 1000

const ROME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Rome', year: 'numeric', month: 'numeric', day: 'numeric',
})

/** Il giorno di calendario italiano di un istante, come numero di giorni dal 1/1/1970. */
export function romeDay(when) {
  const parts = ROME.formatToParts(new Date(when))
  const get = (t) => Number(parts.find(p => p.type === t)?.value)
  return Date.UTC(get('year'), get('month') - 1, get('day')) / DAY_MS
}

/**
 * Scadenza di un piano: giorni mancanti e giorno di scadenza.
 * `dueDate` è la mezzanotte locale di quel giorno (per etichette e calendari).
 */
export function planDue(plan, lastLog, now = new Date()) {
  const base = lastLog?.performed_at || plan.created_at
  const dueDay = romeDay(base) + (Number(plan.frequency_days) || 0)
  const iso = new Date(dueDay * DAY_MS).toISOString().slice(0, 10)
  const [y, m, d] = iso.split('-').map(Number)
  return { daysLeft: dueDay - romeDay(now), dueISO: iso, dueDate: new Date(y, m - 1, d) }
}

/** Solo i giorni mancanti: 0 = scade oggi, negativo = scaduta. */
export const planDaysLeft = (plan, lastLog, now) => planDue(plan, lastLog, now).daysLeft

/** Etichetta breve, la stessa in tutta l'app. */
export function dueLabel(daysLeft) {
  if (daysLeft < 0) return `Scaduta da ${-daysLeft}g`
  if (daysLeft === 0) return 'Scade oggi'
  if (daysLeft <= 7) return `Scade tra ${daysLeft}g`
  return `Tra ${daysLeft}g`
}

export function getTrafficLight(plan, lastLog, now) {
  const daysLeft = planDaysLeft(plan, lastLog, now)
  const label = dueLabel(daysLeft)
  if (daysLeft <= 0) return { daysLeft, status: 'overdue', label, color: '#ef4444', urgent: true }
  if (daysLeft <= 7) return { daysLeft, status: 'warning', label, color: '#f59e0b', urgent: true }
  return { daysLeft, status: 'ok', label, color: '#22c55e', urgent: false }
}
