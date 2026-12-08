// deno test supabase/functions/mcp/lib.test.ts
import { assert, assertEquals, assertThrows } from 'jsr:@std/assert@1'
import {
  attachmentType, checkDownloadUrl, componentTree, directDownloadUrl, nameplateFromText, planDue,
  safeFileName, sanitizeSearch,
} from './lib.ts'

Deno.test('sanitizeSearch toglie la sintassi dei filtri PostgREST', () => {
  assertEquals(sanitizeSearch('kosme, (drop) *%'), 'kosme drop')
  assertEquals(sanitizeSearch('FO 118501'), 'FO 118501')
  assertEquals(sanitizeSearch(undefined), '')
})

Deno.test('planDue segue maintenanceStatus.js', () => {
  const now = new Date('2026-12-08T10:00:00Z')
  const plan = { frequency_days: 7, created_at: '2026-11-01T10:00:00Z' }
  assertEquals(planDue(plan, '2026-12-01T10:00:00Z', now).status, 'scaduta') // scade oggi
  assertEquals(planDue(plan, '2026-12-01T10:00:00Z', now).label, 'Scade oggi')
  assertEquals(planDue(plan, '2026-12-05T10:00:00Z', now).status, 'in_scadenza')
  assertEquals(planDue({ frequency_days: 30, created_at: '2026-12-07T10:00:00Z' }, null, now).status, 'in_regola')
  const late = planDue(plan, null, now)
  assertEquals(late.status, 'scaduta')
  assert(late.days_left < 0)
  assertEquals(planDue(plan, '2026-12-05T10:00:00Z', now).due_date, '2026-12-12')
})

Deno.test('planDue conta i giorni di calendario italiani, non blocchi di 24 ore', () => {
  // Il caso visto l'8/12: 180 giorni dal 10 giugno alle 15 italiane. In calendario è scaduto il 7.
  const now = new Date('2026-12-08T13:35:00Z')
  const fgas = planDue({ frequency_days: 180, created_at: '2026-01-01T00:00:00Z' }, '2026-06-10T13:00:00Z', now)
  assertEquals([fgas.due_date, fgas.days_left, fgas.label], ['2026-12-07', -1, 'Scaduta da 1 g'])
  // Fatto alle 23:50 italiane (22:50 UTC d'inverno): conta il giorno italiano, non quello UTC
  const late = planDue({ frequency_days: 10, created_at: '2026-01-01T00:00:00Z' }, '2026-11-27T22:50:00Z', now)
  assertEquals([late.due_date, late.days_left, late.label], ['2026-12-07', -1, 'Scaduta da 1 g'])
  // Fatto a mezzanotte e mezza italiana (23:30 UTC del giorno prima): il giorno è quello italiano
  const early = planDue({ frequency_days: 10, created_at: '2026-01-01T00:00:00Z' }, '2026-11-27T23:30:00Z', now)
  assertEquals([early.due_date, early.days_left, early.label], ['2026-12-08', 0, 'Scade oggi'])
  // A cavallo del cambio d'ora (25 ottobre): 60 giorni dall'8 ottobre (00:30 italiane) sono il 7 dicembre
  const dst = planDue({ frequency_days: 60, created_at: '2026-01-01T00:00:00Z' }, '2026-10-07T22:30:00Z', now)
  assertEquals(dst.due_date, '2026-12-07')
  // Subito dopo la mezzanotte italiana dell'8 il piano del 7 è già scaduto da un giorno
  const justAfter = planDue({ frequency_days: 10, created_at: '2026-01-01T00:00:00Z' }, '2026-11-27T12:00:00Z', new Date('2026-12-07T23:05:00Z'))
  assertEquals(justAfter.days_left, -1)
})

Deno.test('componentTree: gruppi con i loro pezzi, orfani in cima', () => {
  const t = componentTree([
    { id: 'g1', parent_id: null, name: 'Riempitrice' },
    { id: 'p1', parent_id: 'g1', name: 'Valvola' },
    { id: 'p2', parent_id: 'gone', name: 'Orfano' },
    { id: 'g2', parent_id: null, name: 'Tappatore' },
  ])
  assertEquals(t.map(c => c.name), ['Riempitrice', 'Orfano', 'Tappatore'])
  assertEquals(t[0].pezzi?.map(c => c.name), ['Valvola'])
})

Deno.test('nameplateFromText: testo, fonte ai, foto tenuta', () => {
  const np = nameplateFromText({ photo_url: 'https://x/p.jpg', text: 'vecchio' }, ' 400 V\n18 kW ', { id: 'u1', name: 'Marco' })!
  assertEquals(np.text, '400 V\n18 kW')
  assertEquals(np.source, 'ai')
  assertEquals(np.photo_url, 'https://x/p.jpg')
  assertEquals(nameplateFromText(null, '  ', { id: 'u1', name: 'Marco' }), null)
  assertEquals(nameplateFromText({ photo_url: 'https://x/p.jpg' }, '', { id: 'u1', name: 'M' })?.photo_url, 'https://x/p.jpg')
})

Deno.test('attachmentType e safeFileName', () => {
  assertEquals(attachmentType('application/pdf'), 'pdf')
  assertEquals(attachmentType('', 'Schema QE1.PDF'), 'pdf')
  assertEquals(attachmentType('image/jpeg'), 'image')
  assertEquals(attachmentType('application/zip', 'a.zip'), null)
  assertEquals(safeFileName('../../etc/Manuale d\'uso è.pdf'), 'Manuale_duso_e.pdf')
})

Deno.test('checkDownloadUrl: solo https pubblici', () => {
  assertEquals(checkDownloadUrl('https://beertec.de/manual.pdf').hostname, 'beertec.de')
  for (const bad of ['http://x.it/a.pdf', 'https://localhost/a', 'https://127.0.0.1/a', 'https://10.0.0.5/a',
    'https://192.168.1.2/a', 'https://172.20.0.1/a', 'https://169.254.169.254/latest', 'https://[::1]/a', 'https://2130706433/a', 'nonunurl']) {
    assertThrows(() => checkDownloadUrl(bad), Error, undefined, bad)
  }
})

Deno.test('directDownloadUrl: link di condivisione Drive', () => {
  assertEquals(
    directDownloadUrl(new URL('https://drive.google.com/file/d/1AbC_d-9/view?usp=sharing')).href,
    'https://drive.google.com/uc?export=download&id=1AbC_d-9',
  )
  assertEquals(directDownloadUrl(new URL('https://x.it/a.pdf')).href, 'https://x.it/a.pdf')
})
