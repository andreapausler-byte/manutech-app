/**
 * Scadenza di un piano di manutenzione in giorni di calendario, ora italiana.
 *
 * scadenza = giorno dell'ultimo intervento (o della creazione) + N giorni
 * giorni mancanti = scadenza - oggi   (0 = scade oggi, < 0 = scaduta)
 *
 * Lo stesso calcolo lo fanno l'app (src/lib/maintenanceStatus.js) e il
 * database (plan_due_date / plan_days_left, migration 072): se cambia qui,
 * cambia anche lì.
 */

const DAY_MS = 24 * 60 * 60 * 1000

const ROME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Rome', year: 'numeric', month: 'numeric', day: 'numeric',
})

/** Il giorno di calendario italiano di un istante, come numero di giorni dal 1/1/1970. */
export function romeDay(when: string | number | Date): number {
  const parts = ROME.formatToParts(new Date(when))
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value)
  return Date.UTC(get('year'), get('month') - 1, get('day')) / DAY_MS
}

/** Giorni mancanti e giorno di scadenza (AAAA-MM-GG) di un piano. */
export function planDueDays(
  cycleStart: string | number | Date,
  frequencyDays: number,
  now: string | number | Date = new Date(),
): { daysLeft: number; dueDate: string } {
  const due = romeDay(cycleStart) + Number(frequencyDays || 0)
  return {
    daysLeft: due - romeDay(now),
    dueDate: new Date(due * DAY_MS).toISOString().slice(0, 10),
  }
}
