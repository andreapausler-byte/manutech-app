/**
 * Chi crea una segnalazione ne diventa responsabile.
 *
 * La segnalazione nasce assegnata a chi la crea: compare nel suo «Oggi» e
 * nei suoi «Solo i miei» finché non la passa a un collega o a un fornitore
 * (già in creazione, oppure dopo: «Prendi tu» dal telefono, l'assegnazione
 * dalla console). Così nessun ticket nasce senza un nome sopra.
 *
 * Vale per chi può lavorare un ticket (tecnico, admin). L'operatore segnala
 * e basta: il suo ticket resta «aperta» per lo smistamento, come prima.
 */

const OWNER_ROLES = ['tecnico', 'admin']

export function ownsCreatedTickets(user) {
  return !!user?.id && OWNER_ROLES.includes(user.role)
}

// Opzioni del selettore «Assegna a» nei moduli di creazione. Per chi ne
// diventa responsabile «Nessuno» non c'è più: al suo posto «A me».
export function assignOptions(user) {
  return ownsCreatedTickets(user)
    ? [
        { id: 'self', label: 'A me' },
        { id: 'internal', label: 'Collega' },
        { id: 'external', label: 'Fornitore' },
      ]
    : [
        { id: 'none', label: 'Nessuno' },
        { id: 'internal', label: 'Tecnico' },
        { id: 'external', label: 'Fornitore' },
      ]
}

export function defaultAssignMode(user) {
  return ownsCreatedTickets(user) ? 'self' : 'none'
}

// Una bozza salvata prima di questa regola può avere 'none': per chi ne
// diventa responsabile vale come 'self'. Anche «Collega» senza nessuno
// scelto ricade su chi crea, invece di lasciare il ticket senza nome.
export function effectiveAssignMode(mode, user) {
  if (!ownsCreatedTickets(user)) return mode || 'none'
  if (!mode || mode === 'none') return 'self'
  return mode
}

/**
 * Campi di assegnazione per la insert del report.
 *   mode       'self' | 'internal' | 'external' | 'none'
 *   assignTo   id del collega scelto (mode 'internal')
 *   assignName nome del fornitore (mode 'external')
 *   users      elenco utenti tra cui cercare il collega
 * Ritorna { assigned_to, assigned_to_name, status, assignee } dove
 * assignee è l'utente interno a cui va il ticket (o null).
 */
export function resolveCreationAssignment({ mode, assignTo = '', assignName = '', users = [], user }) {
  const m = effectiveAssignMode(mode, user)
  if (m === 'external' && assignName.trim()) {
    return { assigned_to: null, assigned_to_name: assignName.trim(), status: 'assegnata', assignee: null }
  }
  if (m === 'internal' && assignTo) {
    const colleague = users.find(u => u.id === assignTo)
    if (colleague) {
      return { assigned_to: colleague.id, assigned_to_name: colleague.name, status: 'assegnata', assignee: colleague }
    }
  }
  if (ownsCreatedTickets(user)) {
    return { assigned_to: user.id, assigned_to_name: user.name, status: 'assegnata', assignee: user }
  }
  return { assigned_to: null, assigned_to_name: null, status: 'aperta', assignee: null }
}

/**
 * Avvisa il collega a cui è stato passato il ticket già in creazione: lo
 * stesso avviso «assigned» dell'assegnazione da console. Chi si assegna il
 * proprio ticket non riceve nulla.
 */
export function notifyAssignedAtCreation(db, { report, assignee, user }) {
  if (!report?.id || !assignee?.id || assignee.id === user?.id) return
  db.addNotification({
    type: 'assigned',
    title: '📋 Segnalazione assegnata a te',
    body: `${user?.name} ti ha assegnato: "${report.title}"`,
    report_id: report.id, from_user: user?.id, target_user: assignee.id,
  }).catch(e => console.warn('Side effect failed:', e.message))
}
