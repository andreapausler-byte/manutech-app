/**
 * keyboardViewport — Pannelli sempre sopra la tastiera
 *
 * Su Android (Chrome dal 108, e le PWA installate) la tastiera si appoggia
 * sopra la pagina senza rimpicciolirla: un pannello fisso a fondo schermo
 * resta lungo quanto prima e la sua parte bassa (ultimi campi, pulsante
 * Salva) finisce sotto i tasti, dove nessuno scorrimento la riporta.
 *
 * Qui si ascolta la VisualViewport, cioè la parte di schermo che si vede
 * davvero, e si tiene aggiornato su <html>:
 *  - --vv-top / --vv-height  dove sta e quanto è alta l'area visibile
 *  - la classe kb-open       quando la tastiera ne copre una parte
 * I pannelli con le classi kb-fit (contenitore) e kb-sheet (foglio)
 * si adattano da soli (vedi styles/index.css). Il campo in cui si sta
 * scrivendo viene riportato in vista dentro il pannello.
 *
 * Si installa una volta sola, in main.jsx. Niente React: nessun render
 * a ogni pixel di tastiera.
 */

// Sotto questa soglia è la barra dell'indirizzo che compare, non la tastiera.
const KEYBOARD_MIN_PX = 150

const EDITABLE = 'input, textarea, select, [contenteditable="true"]'

export function readKeyboardState(win) {
  const vv = win.visualViewport
  const root = win.document.documentElement
  // Alto «di riferimento»: su Android innerHeight non cambia con la
  // tastiera, su iOS sì; clientHeight resta fermo su entrambi.
  const full = Math.max(win.innerHeight || 0, root.clientHeight || 0)
  const zoomed = Math.abs((vv.scale || 1) - 1) > 0.01
  const covered = full - vv.height
  return {
    top: Math.max(0, Math.round(vv.offsetTop)),
    height: Math.round(vv.height),
    open: !zoomed && covered > KEYBOARD_MIN_PX,
  }
}

// Il campo attivo, se sta in un pannello adattato, torna in vista:
// la tastiera ha appena accorciato il pannello e lui può esserne uscito.
function revealFocused(doc) {
  const el = doc.activeElement
  if (!el || typeof el.matches !== 'function' || !el.matches(EDITABLE)) return
  if (!el.closest('.kb-fit')) return
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

export function installKeyboardViewport(win = typeof window !== 'undefined' ? window : null) {
  if (!win || !win.visualViewport) return () => {}
  const vv = win.visualViewport
  const doc = win.document
  const root = doc.documentElement
  let frame = 0
  let wasOpen = false

  const apply = () => {
    frame = 0
    const { top, height, open } = readKeyboardState(win)
    root.style.setProperty('--vv-top', `${top}px`)
    root.style.setProperty('--vv-height', `${height}px`)
    root.classList.toggle('kb-open', open)
    // Dopo il nuovo layout: prima si sposta il pannello, poi il campo.
    if (open) win.requestAnimationFrame(() => revealFocused(doc))
    wasOpen = open
  }
  const schedule = () => { if (!frame) frame = win.requestAnimationFrame(apply) }

  // Un campo toccato a tastiera già aperta: il pannello non cambia misura,
  // ma il campo potrebbe stare sotto il bordo.
  const onFocusIn = () => { if (wasOpen) win.requestAnimationFrame(() => revealFocused(doc)) }

  vv.addEventListener('resize', schedule)
  vv.addEventListener('scroll', schedule)
  doc.addEventListener('focusin', onFocusIn)
  apply()

  return () => {
    vv.removeEventListener('resize', schedule)
    vv.removeEventListener('scroll', schedule)
    doc.removeEventListener('focusin', onFocusIn)
    if (frame) win.cancelAnimationFrame(frame)
    root.classList.remove('kb-open')
  }
}
