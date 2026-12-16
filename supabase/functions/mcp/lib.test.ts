// deno test supabase/functions/mcp/lib.test.ts
import { assert, assertEquals, assertThrows } from 'jsr:@std/assert@1'
import {
  attachmentType, chatMessageText, checkDownloadUrl, cleanOrigin, closureAnalysisReason, closureSummary,
  componentTree, describeLogMedia, describeLogUpdate, directDownloadUrl, emailsIn, findRepeatedFailure,
  involvedPeople, originLabel, originShort, resolveAssignee, romeDateTime, senderName,
  describeMapPosition, findDuplicateLog, formatMinutes, logDocuments, mapPositionFrom,
  logMediaFromDocuments, nameplateFromText, parsePerformedAt, planDue, romeDate, romeDayBounds, romeTime,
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

// ── log_maintenance ──────────────────────────────────────────────────

Deno.test('romeTime: ora italiana, inverno ed estate', () => {
  assertEquals(romeTime(2026, 12, 9, 12).toISOString(), '2026-12-09T11:00:00.000Z')
  assertEquals(romeTime(2026, 7, 15, 12).toISOString(), '2026-07-15T10:00:00.000Z')
  // Il giorno del cambio d'ora (25 ottobre 2026, alle 3 si torna alle 2)
  assertEquals(romeTime(2026, 10, 25, 0).toISOString(), '2026-10-24T22:00:00.000Z')
  assertEquals(romeTime(2026, 10, 25, 12).toISOString(), '2026-10-25T11:00:00.000Z')
})

Deno.test('parsePerformedAt: una data senza ora è mezzogiorno italiano, non il giorno prima in UTC', () => {
  const now = new Date('2026-12-09T16:00:00Z')
  const d = parsePerformedAt('2026-12-09', now)
  assertEquals(d.toISOString(), '2026-12-09T11:00:00.000Z')
  assertEquals(romeDate(d), '2026-12-09')
  // D'estate mezzogiorno è alle 10 UTC
  assertEquals(parsePerformedAt('2026-07-15', now).toISOString(), '2026-07-15T10:00:00.000Z')
  // Oggi, prima di mezzogiorno: adesso, non nel futuro
  const morning = new Date('2026-12-09T08:30:00Z')
  assertEquals(parsePerformedAt('2026-12-09', morning).toISOString(), morning.toISOString())
  // Senza data: adesso
  assertEquals(parsePerformedAt(undefined, now).toISOString(), now.toISOString())
  assertEquals(parsePerformedAt('  ', now).toISOString(), now.toISOString())
})

Deno.test('parsePerformedAt: ora senza fuso = ora italiana, con fuso così com\'è', () => {
  const now = new Date('2026-12-09T16:00:00Z')
  assertEquals(parsePerformedAt('2026-12-09T08:30', now).toISOString(), '2026-12-09T07:30:00.000Z')
  assertEquals(parsePerformedAt('2026-12-09 08:30:15', now).toISOString(), '2026-12-09T07:30:15.000Z')
  assertEquals(parsePerformedAt('2026-12-09T08:30:00Z', now).toISOString(), '2026-12-09T08:30:00.000Z')
  assertEquals(parsePerformedAt('2026-12-09T08:30:00+01:00', now).toISOString(), '2026-12-09T07:30:00.000Z')
  // Mezzanotte e mezza italiana del 9 è ancora l'8 in UTC: il giorno resta il 9
  assertEquals(romeDate(parsePerformedAt('2026-12-09T00:30', now)), '2026-12-09')
})

Deno.test('parsePerformedAt: niente futuro, niente date inventate', () => {
  const now = new Date('2026-12-09T16:00:00Z')
  assertThrows(() => parsePerformedAt('2026-12-10', now), Error, 'nel futuro')
  assertThrows(() => parsePerformedAt('2026-12-09T18:00', now), Error, 'nel futuro') // 17 UTC
  assertEquals(parsePerformedAt('2026-12-09T17:03', now).toISOString(), '2026-12-09T16:03:00.000Z') // 3 min di orologio
  assertThrows(() => parsePerformedAt('2026-02-30', now), Error, 'inesistente')
  assertThrows(() => parsePerformedAt('09/12/2026', now), Error, 'AAAA-MM-GG')
  assertThrows(() => parsePerformedAt('ieri', now), Error, 'non valida')
  assertThrows(() => parsePerformedAt('2026-12-09T25:00', now), Error, 'Ora non valida')
  assertThrows(() => parsePerformedAt('1999-12-31', now), Error, 'troppo vecchia')
})

Deno.test('romeDayBounds: il giorno italiano in UTC', () => {
  assertEquals(romeDayBounds('2026-12-09T11:00:00Z'), {
    day: '2026-12-09', start: '2026-12-08T23:00:00.000Z', end: '2026-12-09T23:00:00.000Z',
  })
  // Alle 23:30 UTC dell'8 in Italia è già il 9
  assertEquals(romeDayBounds('2026-12-08T23:30:00Z').day, '2026-12-09')
  // Il giorno del cambio d'ora dura 25 ore
  const dst = romeDayBounds('2026-10-25T12:00:00Z')
  assertEquals([dst.start, dst.end], ['2026-10-24T22:00:00.000Z', '2026-10-25T23:00:00.000Z'])
})

Deno.test('findDuplicateLog: col piano conta il piano, senza piano il titolo', () => {
  const sameDay = [
    { id: 'l1', plan_id: 'p-fgas', title: 'Controllo perdite F-GAS' },
    { id: 'l2', plan_id: null, title: 'Sostituita  tenuta meccanica' },
  ]
  assertEquals(findDuplicateLog(sameDay, { plan_id: 'p-fgas', title: 'altro titolo' })?.id, 'l1')
  assertEquals(findDuplicateLog(sameDay, { plan_id: 'p-olio', title: 'Controllo perdite F-GAS' }), undefined)
  assertEquals(findDuplicateLog(sameDay, { title: 'sostituita tenuta MECCANICA ' })?.id, 'l2')
  // Senza piano ma col titolo di un piano registrato: è il doppione di chi ha dimenticato plan_id
  assertEquals(findDuplicateLog(sameDay, { title: 'controllo perdite f-gas' })?.id, 'l1')
  assertEquals(findDuplicateLog(sameDay, { title: 'Pulizia condensatore' }), undefined)
  assertEquals(findDuplicateLog([{ id: 'x', title: 'Acidità olio' }], { title: 'acidita olio' })?.id, 'x')
})

Deno.test('logMediaFromDocuments: documenti della macchina nel formato media dell\'app', () => {
  const base = 'https://x.supabase.co/storage/v1/object/public/attachments/machines/m1/docs'
  const attachments = [
    { type: 'pdf', category: 'intervento_esterno', name: 'FdL 487 Proservice', url: `${base}/1-FdL_487.pdf` },
    { type: 'image', category: 'foto', name: 'Targa', url: `${base}/2-targa.jpg` },
    { type: 'video', category: 'foto', name: 'Rumore', url: `${base}/3-rumore.mp4` },
  ]
  assertEquals(logMediaFromDocuments(attachments, [`${base}/1-FdL_487.pdf`, 'machines/m1/docs/2-targa.jpg', `${base}/1-FdL_487.pdf`]), [
    { type: 'pdf', url: `${base}/1-FdL_487.pdf`, name: 'FdL 487 Proservice' },
    { type: 'photo', url: `${base}/2-targa.jpg`, name: 'Targa' },
  ])
  assertThrows(() => logMediaFromDocuments(attachments, [`${base}/3-rumore.mp4`]), Error, 'solo PDF e foto')
  assertThrows(() => logMediaFromDocuments(attachments, ['https://altro.it/FdL_487.pdf']), Error, 'non trovato')
  // Un nome di file da solo non basta: potrebbe essere di un'altra macchina
  assertThrows(() => logMediaFromDocuments(attachments, ['1-FdL_487.pdf']), Error, 'non trovato')
})

Deno.test('logDocuments: i tre formati di media', () => {
  assertEquals(logDocuments([
    { type: 'pdf', url: 'https://x/a.pdf', name: 'FdL 487' },
    { type: 'document', url: 'https://x/b.pdf', name: 'foglio.pdf' },
    { type: 'photo', url: 'https://x/c.jpg' },
    { type: 'image', url: 'https://x/d.jpg', name: 'Filtro' },
    { type: 'pdf' },
  ]), [
    { nome: 'FdL 487', tipo: 'pdf', url: 'https://x/a.pdf' },
    { nome: 'foglio.pdf', tipo: 'pdf', url: 'https://x/b.pdf' },
    { tipo: 'foto', url: 'https://x/c.jpg' },
    { nome: 'Filtro', tipo: 'foto', url: 'https://x/d.jpg' },
  ])
  assertEquals(logDocuments(null), [])
})

Deno.test('formatMinutes e describeLogMedia: come l\'app', () => {
  assertEquals([formatMinutes(45), formatMinutes(60), formatMinutes(90), formatMinutes(null), formatMinutes(0)], ['45 min', '1h', '1h 30min', null, null])
  assertEquals(describeLogMedia([
    { type: 'pdf', name: 'Ricevuta Banca Dati F-GAS', url: 'a' }, { type: 'photo', name: 'IMG_1.jpg', url: 'b' }, { type: 'photo', url: 'c' },
  ]), 'Ricevuta Banca Dati F-GAS, 2 foto')
})

Deno.test('describeLogUpdate: il prima → dopo dei soli campi cambiati, con le parole dell\'app', () => {
  const before = { description: 'Controllo ok', parts_replaced: null, duration_minutes: 30, contractor_name: null, contractor_reference: null, is_external: false }
  assertEquals(describeLogUpdate(before, { duration_minutes: 90 }), ['Durata: 30 min → 1h 30min'])
  assertEquals(describeLogUpdate(before, { description: null }), ['Cosa è stato fatto: «Controllo ok» → —'])
  assertEquals(
    describeLogUpdate(before, { is_external: true, contractor_name: 'Proservice', contractor_reference: 'FdL 487' }, [{ type: 'pdf', name: 'FdL 487.pdf', url: 'x' }]),
    ['Ditta: — → «Proservice»', 'Rif.: — → «FdL 487»', 'Segnato come intervento di ditta esterna', 'Allegati aggiunti: FdL 487.pdf'],
  )
  // Testi lunghi tagliati come nella cronologia dell'app
  const long = 'a'.repeat(80)
  assertEquals(describeLogUpdate({}, { description: long }), [`Cosa è stato fatto: — → «${'a'.repeat(59)}…»`])
  assertEquals(describeLogUpdate(before, {}), [])
})

// ── Segnalazioni da email e messaggi ─────────────────────────────────

Deno.test('cleanOrigin: indirizzi estratti e minuscoli, data in ISO, campi vuoti tolti', () => {
  const o = cleanOrigin({
    from: ' Proservice  <Assistenza@Proservice.it> ',
    subject: 'Re:   perdita\nGF2',
    sent_at: '2026-12-09T10:30:00+01:00',
    participants: ['andrea@amarcord.it, Marco <marco.bianchi@amarcord.it>', 'assistenza@proservice.it', 'nessuna mail'],
    thread_ref: ' t-1 ', message_ref: '',
  })
  assertEquals(o, {
    channel: 'email', from: 'Proservice <Assistenza@Proservice.it>', subject: 'Re: perdita GF2', sent_at: '2026-12-09T09:30:00.000Z',
    participants: ['assistenza@proservice.it', 'andrea@amarcord.it', 'marco.bianchi@amarcord.it'], thread_ref: 't-1',
  })
  assertEquals(cleanOrigin({ channel: 'whatsapp', from: 'Mario 333 1234567' }), { channel: 'whatsapp', from: 'Mario 333 1234567' })
  assertThrows(() => cleanOrigin({ from: '' }), Error, 'origin.from')
  assertThrows(() => cleanOrigin({ from: 'x', channel: 'piccione' }), Error, 'Canale non valido')
  assertThrows(() => cleanOrigin({ from: 'x', sent_at: 'ieri sera' }), Error, 'origin.sent_at non valido')
  assertEquals(emailsIn(['a@b.it; A@B.it', null, 'c.d@e-f.com']), ['a@b.it', 'c.d@e-f.com'])
})

Deno.test('Origine a parole: in cronologia, nelle notifiche e in testa al messaggio in chat', () => {
  const o = cleanOrigin({ from: 'Proservice <assistenza@proservice.it>', subject: 'Re: perdita', sent_at: '2026-07-01T06:05:00Z' })
  // D'estate l'ora italiana è UTC+2
  assertEquals(romeDateTime('2026-07-01T06:05:00Z'), '01/07/2026 08:05')
  assertEquals(originLabel(o), 'email di Proservice <assistenza@proservice.it> del 01/07/2026 08:05, «Re: perdita»')
  assertEquals(originShort(o), 'email di Proservice')
  assertEquals(chatMessageText('  Passano domani.  ', o), '✉️ Da email di Proservice · 01/07/2026 08:05 · «Re: perdita»\n\nPassano domani.')
  assertEquals(chatMessageText('Solo testo', null), 'Solo testo')
  const call = cleanOrigin({ channel: 'telefono', from: 'Marco' })
  assertEquals([originLabel(call), chatMessageText('Arriva alle 9', call)], ['telefonata di Marco', '📞 Da telefonata di Marco\n\nArriva alle 9'])
  assertEquals([senderName('"Mario Rossi" <m@x.it>'), senderName('<m@x.it>'), senderName('m@x.it')], ['Mario Rossi', 'm@x.it', 'm@x.it'])
})

const PEOPLE = [
  { id: 'u-andrea', name: 'Andrea', email: 'andrea@amarcord.it', role: 'admin', status: 'active' },
  { id: 'u-marco', name: 'Marco Bianchi', email: 'marco.bianchi@amarcord.it', role: 'tecnico', status: 'active' },
  { id: 'u-marta', name: 'Marta Bianchi', email: 'marta@amarcord.it', role: 'tecnico', status: 'active' },
  { id: 'u-niccolo', name: 'Niccolò Russo', email: 'n.russo@amarcord.it', role: 'operatore', status: 'active' },
  { id: 'u-paolo', name: 'Paolo Rossi', email: 'paolo@amarcord.it', role: 'tecnico', status: 'disabled' },
]

Deno.test('resolveAssignee: me, id, email, nome anche parziale; ambigui e disattivati rifiutati', () => {
  const me = { id: 'u-andrea' }
  assertEquals(resolveAssignee(PEOPLE, 'me', me).id, 'u-andrea')
  assertEquals(resolveAssignee(PEOPLE, 'A me', me).id, 'u-andrea')
  assertEquals(resolveAssignee(PEOPLE, 'u-marta', me).id, 'u-marta')
  assertEquals(resolveAssignee(PEOPLE, 'MARCO.BIANCHI@amarcord.it', me).id, 'u-marco')
  assertEquals(resolveAssignee(PEOPLE, 'marco', me).id, 'u-marco')
  assertEquals(resolveAssignee(PEOPLE, 'niccolo', me).id, 'u-niccolo')
  assertEquals(resolveAssignee(PEOPLE, 'Marta Bianchi', me).id, 'u-marta')
  assertThrows(() => resolveAssignee(PEOPLE, 'Bianchi', me), Error, 'corrisponde a più persone: Marco Bianchi (tecnico), Marta Bianchi (tecnico)')
  assertThrows(() => resolveAssignee(PEOPLE, 'Paolo', me), Error, 'Nessun collega «Paolo»')
  assertThrows(() => resolveAssignee(PEOPLE, 'u-paolo', me), Error, 'Nessun collega')
})

Deno.test('involvedPeople: senza chi aggiorna né disattivati; i colleghi dalle email; gli altri indirizzi fuori', () => {
  const out = involvedPeople({
    ids: ['u-niccolo', 'u-marco', null, 'u-marco', 'u-andrea', 'u-paolo', 'u-sconosciuto'],
    emails: ['Marta@amarcord.it', 'andrea@amarcord.it', 'marco.bianchi@amarcord.it', 'paolo@amarcord.it', 'info@ditta.it', 'info@ditta.it'],
    users: PEOPLE,
    me: 'u-andrea',
  })
  assertEquals(out.users.map(u => u.id), ['u-niccolo', 'u-marco', 'u-marta'])
  assertEquals(out.fromEmails.map(u => u.id), ['u-marta'])
  // Paolo è disattivato: per gli avvisi vale come un indirizzo esterno
  assertEquals(out.external, ['paolo@amarcord.it', 'info@ditta.it'])
})

Deno.test('Chiusura: la riga sul perché per lo stesso guasto entro 30 giorni o per una macchina critica', () => {
  const now = new Date('2026-12-09T12:00:00Z')
  const closures = [
    { id: 'a', display_id: 'TK-26300-01', closed_at: '2026-10-27T10:00:00Z', closure_cause_code: 'usura', component_id: null }, // 43 giorni fa
    { id: 'b', display_id: 'TK-26330-01', closed_at: '2026-11-26T10:00:00Z', closure_cause_code: 'usura', component_id: 'pompa' },
    { id: 'c', display_id: 'TK-26335-01', closed_at: '2026-12-01T10:00:00Z', closure_cause_code: 'rottura', component_id: null },
  ]
  assertEquals(findRepeatedFailure({ reportId: 'x', causeCode: 'usura', recentClosures: closures, now })?.id, 'b')
  assertEquals(findRepeatedFailure({ reportId: 'x', causeCode: 'usura', componentId: 'motore', recentClosures: closures, now }), null)
  assertEquals(findRepeatedFailure({ reportId: 'b', causeCode: 'usura', recentClosures: closures, now }), null)
  assertEquals(findRepeatedFailure({ reportId: 'x', causeCode: 'altro', recentClosures: closures, now }), null)
  assertEquals(closureAnalysisReason({ repeat: closures[1] }), 'si è già rotto per la stessa causa il 26/11/2026 (TK-26330-01)')
  assertEquals(closureAnalysisReason({ criticality: 'alta' }), 'la macchina è a criticità alta')
  assertEquals(closureAnalysisReason({ criticality: 'media' }), null)
  assertEquals(closureSummary({ cause_code: 'elettrico', action_code: 'ripristinato', hours: 0.5 }), 'Elettrico / sensore · Ripristinato · 0.5h')
})

Deno.test('mapPositionFrom: mm arrotondati, soglia della RPC 069, conf e basis di chi scrive', () => {
  const now = new Date('2026-12-16T10:30:00Z')
  const me = { id: 'u-andrea', name: 'Andrea' }
  assertEquals(mapPositionFrom({ x: 153935.6, y: 107705.2, conf: 'layout', basis: ' Legenda n. 20 ' }, me, now), {
    x: 153936, y: 107705, conf: 'layout', basis: 'Legenda n. 20',
    updated_at: '2026-12-16T10:30:00.000Z', updated_by: 'u-andrea', updated_by_name: 'Andrea',
  })
  assertThrows(() => mapPositionFrom({ x: 1_000_001, y: 0, conf: 'dwg', basis: 'x' }, me), Error, 'fuori dalla planimetria')
  assertThrows(() => mapPositionFrom({ x: NaN, y: 0, conf: 'dwg', basis: 'x' }, me), Error, 'coordinate')
  assertThrows(() => mapPositionFrom({ x: 1, y: 1, conf: 'dwg', basis: '   ' }, me), Error, 'basis')
  assertThrows(() => mapPositionFrom({ x: 1, y: 1, conf: 'sicura' as never, basis: 'x' }, me), Error, 'conf')
})

Deno.test('describeMapPosition: come la legge machineMapPosition dell\'app', () => {
  assertEquals(describeMapPosition(null), null)
  assertEquals(describeMapPosition({ conf: 'dwg' }), null)
  // conf sconosciuta: «stimata», come nell'app.
  assertEquals(describeMapPosition({ x: '168326', y: 108510, conf: 'boh', basis: 'Posizionata a mano sulla mappa',
    updated_at: '2026-12-16T10:08:24.860999+00:00', updated_by_name: 'Andrea' }), {
    x: 168326, y: 108510, origine: 'Stimata', conf: 'stimata', base: 'Posizionata a mano sulla mappa', aggiornata: '2026-12-16', da: 'Andrea',
  })
})
