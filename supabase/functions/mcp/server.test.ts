// deno test supabase/functions/mcp/server.test.ts
//
// log_maintenance chiamato come lo chiama Claude: una richiesta MCP
// (tools/call) al vero handler, con un Supabase finto in memoria al posto
// del database. Il finto fa quello che conta qui: la RLS di lettura per
// org, la RPC create_maintenance_log (028), insert e update, la funzione
// ingest-knowledge. Niente rete, niente database di produzione.
import { assert, assertEquals, assertMatch, assertStringIncludes } from 'jsr:@std/assert@1'
import { createMcpHandler } from 'npm:@modelcontextprotocol/server@2.4.0'
import { buildServer, type Profile } from './server.ts'

type Row = Record<string, any>

// ── Supabase finto ───────────────────────────────────────────────────

class FakeDb {
  tables: Record<string, Row[]> = {}
  rpcCalls: { fn: string; args: Row }[] = []
  invoked: { fn: string; body: Row }[] = []
  constructor(public me: Profile, seed: Record<string, Row[]>) {
    for (const [t, rows] of Object.entries(seed)) this.tables[t] = rows.map(r => ({ ...r }))
  }
  rows(t: string) { return (this.tables[t] ||= []) }
  // RLS di lettura (get_my_org_id): si vede solo la propria org.
  visible(t: string) { return this.rows(t).filter(r => r.org_id === undefined || r.org_id === this.me.org_id) }

  client() {
    return {
      from: (t: string) => new FakeQuery(this, t),
      rpc: (fn: string, args: Row) => {
        this.rpcCalls.push({ fn, args })
        if (fn !== 'create_maintenance_log') return Promise.resolve({ data: null, error: { message: `rpc ${fn} non prevista` } })
        // Come la RPC della 028: ruolo dal profilo, org e autore dal token.
        if (!['admin', 'tecnico'].includes(this.me.role)) {
          return Promise.resolve({ data: null, error: { message: `Permesso negato: ruolo ${this.me.role} non autorizzato` } })
        }
        const row = {
          id: crypto.randomUUID(), machine_id: args._machine_id, plan_id: args._plan_id, report_id: args._report_id,
          component_id: args._component_id, type: args._type, title: args._title, description: args._description,
          performed_by: this.me.id, performed_by_name: args._performed_by_name, duration_minutes: args._duration_minutes,
          parts_replaced: args._parts_replaced, performed_at: new Date(args._performed_at).toISOString(), org_id: this.me.org_id,
          is_external: !!args._is_external, contractor_name: args._contractor_name, contractor_reference: args._contractor_reference,
          media: args._media ?? [], created_at: new Date().toISOString(),
        }
        this.rows('maintenance_logs').push(row)
        return Promise.resolve({ data: { ...row }, error: null })
      },
      functions: {
        invoke: (fn: string, { body }: { body: Row }) => {
          this.invoked.push({ fn, body })
          return Promise.resolve({ data: { ok: true, chunks: 12 }, error: null })
        },
      },
    }
  }
}

class FakeQuery {
  private filters: ((r: Row) => boolean)[] = []
  private sorts: [string, boolean][] = []
  private max?: number
  private op: 'select' | 'insert' | 'update' = 'select'
  private payload: Row | null = null
  private cols = '*'
  private one: 'single' | 'maybe' | null = null
  constructor(private db: FakeDb, private table: string) {}
  select(cols = '*') { this.cols = cols; return this }
  insert(p: Row) { this.op = 'insert'; this.payload = p; return this }
  update(p: Row) { this.op = 'update'; this.payload = p; return this }
  eq(c: string, v: unknown) { this.filters.push(r => r[c] === v); return this }
  in(c: string, vs: unknown[]) { this.filters.push(r => vs.includes(r[c])); return this }
  gte(c: string, v: string) { this.filters.push(r => r[c] >= v); return this }
  lt(c: string, v: string) { this.filters.push(r => r[c] < v); return this }
  order(c: string, o: { ascending?: boolean } = {}) { this.sorts.push([c, o.ascending !== false]); return this }
  limit(n: number) { this.max = n; return this }
  maybeSingle() { this.one = 'maybe'; return this.exec() }
  single() { this.one = 'single'; return this.exec() }
  then<A, B>(ok: (v: { data: any; error: any }) => A, ko?: (e: unknown) => B) { return this.exec().then(ok, ko) }

  private exec(): Promise<{ data: any; error: any }> {
    const db = this.db
    if (this.op === 'insert') {
      const row: Row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...this.payload }
      if (row.org_id !== db.me.org_id) return Promise.resolve({ data: null, error: { message: 'violates row-level security policy' } })
      db.rows(this.table).push(row)
      return Promise.resolve({ data: row, error: null })
    }
    let rows = db.visible(this.table).filter(r => this.filters.every(f => f(r)))
    if (this.op === 'update') {
      for (const r of rows) Object.assign(r, this.payload)
      return Promise.resolve({ data: rows, error: null })
    }
    for (const [c, asc] of [...this.sorts].reverse()) {
      rows = [...rows].sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (asc ? 1 : -1))
    }
    if (this.max !== undefined) rows = rows.slice(0, this.max)
    // Join «alias:tabella(colonne)» sulla chiave alias_id, come PostgREST.
    const joins = [...this.cols.matchAll(/(\w+):(\w+)\(/g)].map(([, alias, t]) => [alias, t])
    const out = rows.map(r => {
      const o: Row = { ...r }
      for (const [alias, t] of joins) o[alias] = db.visible(t).find(x => x.id === r[`${alias}_id`]) || null
      return o
    })
    if (this.one) {
      if (out.length > 1) return Promise.resolve({ data: null, error: { message: 'più di una riga' } })
      if (!out.length && this.one === 'single') return Promise.resolve({ data: null, error: { message: 'nessuna riga' } })
      return Promise.resolve({ data: out[0] ?? null, error: null })
    }
    return Promise.resolve({ data: out, error: null })
  }
}

// ── Lo stabilimento del test ─────────────────────────────────────────
// I tre gruppi frigo HIROSS ICE 360 in Ausiliari, i loro piani, i fogli
// di lavoro Proservice del 9/12 già caricati con upload_document.

const ORG = 'org-amarcord'
const ADMIN: Profile = { id: 'u-andrea', name: 'Andrea', role: 'admin', org_id: ORG }
const NOW = new Date('2026-12-09T16:00:00Z') // 17:00 in Italia

const STORAGE = 'https://progetto.supabase.co/storage/v1/object/public/attachments'
const fdl = (machine: string, n: number) => ({
  type: 'pdf', category: 'intervento_esterno', name: `Proservice FdL ${n}`,
  url: `${STORAGE}/machines/${machine}/docs/176528-FdL_${n}.pdf`, uploaded_at: '2026-12-09T15:00:00Z',
})
const id = (s: string) => `00000000-0000-4000-8000-${s.padStart(12, '0')}`
const GF1 = id('1'), GF2 = id('2'), GF3 = id('3'), OTHER_ORG_MACHINE = id('9')

function seed() {
  const plan = (pid: string, machine: string, name: string, days: number, extra: Row = {}) => ({
    id: id(pid), machine_id: machine, name, frequency_days: days, created_at: '2026-01-10T09:00:00Z',
    current_status: 'da_eseguire', component_id: null, org_id: ORG, ...extra,
  })
  return {
    machines: [
      { id: GF1, name: 'Gruppo Frigo 1', org_id: ORG, attachments: [fdl(GF1, 487), fdl(GF1, 488), fdl(GF1, 482),
        { type: 'video', category: 'foto', name: 'Rumore compressore', url: `${STORAGE}/machines/${GF1}/docs/1-rumore.mp4` }] },
      { id: GF2, name: 'Gruppo Frigo 2', org_id: ORG, attachments: [fdl(GF2, 485), fdl(GF2, 486)] },
      { id: GF3, name: 'Gruppo Frigo 3', org_id: ORG, attachments: [fdl(GF3, 483), fdl(GF3, 484)] },
      { id: OTHER_ORG_MACHINE, name: 'Chiller altrui', org_id: 'org-altra', attachments: [] },
    ],
    maintenance_plans: [
      plan('101', GF1, 'Controllo perdite F-GAS', 365, { current_status: 'in_corso', taken_by: 'u-marco', taken_by_name: 'Marco', taken_at: '2026-12-09T07:00:00Z' }),
      plan('102', GF1, 'Test acidità olio compressori', 365),
      plan('103', GF1, 'Controllo generale chiller', 180, { component_id: id('501') }),
      plan('201', GF2, 'Controllo perdite F-GAS', 365),
      plan('202', GF2, 'Test acidità olio compressori', 365),
      plan('301', GF3, 'Controllo perdite F-GAS', 365),
      plan('302', GF3, 'Test acidità olio compressori', 365),
      plan('901', OTHER_ORG_MACHINE, 'Piano altrui', 30, { org_id: 'org-altra' }),
    ],
    machine_components: [
      { id: id('501'), machine_id: GF1, name: 'Circuito frigorifero', parent_id: null, org_id: ORG },
      { id: id('502'), machine_id: GF2, name: 'Compressore 1', parent_id: null, org_id: ORG },
    ],
    reports: [
      { id: id('701'), display_id: 'TK-26343-01', title: 'Allarme alta pressione', machine_id: GF1, machine: 'Gruppo Frigo 1', org_id: ORG },
      { id: id('702'), display_id: 'TK-26343-02', title: 'Perdita acqua', machine_id: GF2, machine: 'Gruppo Frigo 2', org_id: ORG },
    ],
    maintenance_logs: [],
    notifications: [],
  }
}

async function call(db: FakeDb, name: string, args: Row) {
  const handler = createMcpHandler(() => buildServer(db.client() as never, db.me, { now: () => NOW }))
  const res = await handler.fetch(new Request('http://localhost/functions/v1/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name === 'tools/list' ? 'tools/list' : 'tools/call', params: name === 'tools/list' ? {} : { name, arguments: args } }),
  }))
  const raw = await res.text()
  const line = raw.split('\n').find(l => l.startsWith('data: '))
  const msg = JSON.parse(line ? line.slice(6) : raw)
  if (msg.error) return { isError: true, text: String(msg.error.message), msg }
  const textOut = msg.result?.content?.[0]?.text ?? ''
  return { isError: !!msg.result?.isError, text: textOut as string, msg, json: () => JSON.parse(textOut) }
}

const fdlUrl = (machine: string, n: number) => fdl(machine, n).url

// ── Il caso Proservice del 9/12 ──────────────────────────────────────

const PROSERVICE: { machine: string; plan: string; fdl: number; parts?: string }[] = [
  { machine: GF1, plan: id('101'), fdl: 487 },
  { machine: GF1, plan: id('102'), fdl: 488, parts: 'Kit Qwik-Check WIGAM 12001069' },
  { machine: GF1, plan: id('103'), fdl: 482 },
  { machine: GF2, plan: id('201'), fdl: 485 },
  { machine: GF2, plan: id('202'), fdl: 486 },
  { machine: GF3, plan: id('301'), fdl: 483 },
  { machine: GF3, plan: id('302'), fdl: 484 },
]

Deno.test('Proservice 9/12: sette interventi sui tre gruppi frigo, ognuno col suo piano e il suo foglio', async () => {
  const db = new FakeDb(ADMIN, seed())
  for (const job of PROSERVICE) {
    const r = await call(db, 'log_maintenance', {
      machine_id: job.machine, plan_id: job.plan, performed_at: '2026-12-09',
      contractor_name: 'Proservice', contractor_reference: `FdL ${job.fdl}`,
      document_ids: [fdlUrl(job.machine, job.fdl)],
      ...(job.parts ? { parts_replaced: job.parts } : {}),
    })
    assert(!r.isError, r.text)
    const out = r.json!()
    assertEquals(out.registrato, true)
    assertEquals(out.giorno, '2026-12-09')
    assertEquals(out.tipo, 'programmata')
    assertEquals(out.ditta, 'Proservice')
    assertEquals(out.riferimento, `FdL ${job.fdl}`)
    assertEquals(out.documenti_collegati, [{ nome: `Proservice FdL ${job.fdl}`, tipo: 'pdf', url: fdlUrl(job.machine, job.fdl) }])
    assertEquals(out.effetti.notifica, 'inviata')
    assertEquals(out.effetti.biblioteca, 'aggiornata')
  }

  const logs = db.rows('maintenance_logs')
  assertEquals(logs.length, 7)
  for (const l of logs) {
    // Mezzogiorno italiano: in UTC resta il 9, non slitta all'8
    assertEquals(l.performed_at, '2026-12-09T11:00:00.000Z')
    assertEquals([l.type, l.is_external, l.contractor_name, l.org_id, l.performed_by, l.performed_by_name],
      ['programmata', true, 'Proservice', ORG, 'u-andrea', 'Andrea'])
    assertEquals(l.media.length, 1)
    assertEquals(Object.keys(l.media[0]).sort(), ['name', 'type', 'url'])
  }
  // Il titolo è il nome del piano
  assertEquals(logs.find(l => l.contractor_reference === 'FdL 488')?.title, 'Test acidità olio compressori')
  assertEquals(logs.find(l => l.contractor_reference === 'FdL 488')?.parts_replaced, 'Kit Qwik-Check WIGAM 12001069')
  // Il pezzo del piano passa all'intervento (063)
  assertEquals(logs.find(l => l.contractor_reference === 'FdL 482')?.component_id, id('501'))
  assertEquals(logs.find(l => l.contractor_reference === 'FdL 487')?.component_id, null)

  // Come nell'app: una notifica per intervento, a tutta l'org
  const notifs = db.rows('notifications')
  assertEquals(notifs.length, 7)
  assertEquals(notifs[0], { ...notifs[0], type: 'maintenance_completed', title: 'Manutenzione registrata', target_user: null, from_user: 'u-andrea', org_id: ORG })
  assertEquals(notifs[0].body, 'Andrea ha completato "Controllo perdite F-GAS" su Gruppo Frigo 1')

  // Il piano F-GAS che Marco aveva preso in carico torna «da eseguire»
  const fgas = db.rows('maintenance_plans').find(p => p.id === id('101'))!
  assertEquals([fgas.current_status, fgas.taken_by, fgas.taken_by_name, fgas.taken_at], ['da_eseguire', null, null, null])

  // Ogni foglio PDF rilancia la biblioteca della sua macchina
  assertEquals(db.invoked.map(i => [i.fn, i.body.machine_id]), PROSERVICE.map(j => ['ingest-knowledge', j.machine]))
  assertEquals(db.rpcCalls.every(c => c.fn === 'create_maintenance_log'), true)
})

Deno.test('Proservice: la risposta dà la nuova scadenza del piano', async () => {
  const db = new FakeDb(ADMIN, seed())
  const r = await call(db, 'log_maintenance', {
    machine_id: GF1, plan_id: id('103'), performed_at: '2026-12-09',
    contractor_name: 'Proservice', contractor_reference: 'FdL 482', document_ids: [fdlUrl(GF1, 482)],
  })
  const out = r.json!()
  assertEquals(out.piano, 'Controllo generale chiller')
  assertEquals(out.pezzo, 'Circuito frigorifero')
  // 9/12/2026 + 180 giorni = 7/6/2027
  assertEquals(out.prossima_scadenza, {
    ultimo_fatto: '2026-12-09', due_date: '2027-06-07', days_left: 180, status: 'in_regola', label: 'Scade tra 180 g',
  })
})

Deno.test('Doppione: stesso piano nello stesso giorno rifiutato, salvo allow_duplicate', async () => {
  const db = new FakeDb(ADMIN, seed())
  const args = {
    machine_id: GF2, plan_id: id('201'), performed_at: '2026-12-09',
    contractor_name: 'Proservice', contractor_reference: 'FdL 485', document_ids: [fdlUrl(GF2, 485)],
  }
  assert(!(await call(db, 'log_maintenance', args)).isError)
  const again = await call(db, 'log_maintenance', { ...args, performed_at: '2026-12-09T16:30' })
  assert(again.isError)
  assertStringIncludes(again.text, 'Già registrato il 09/12/2026 su «Gruppo Frigo 2»: «Controllo perdite F-GAS» (Proservice, FdL 485)')
  assertStringIncludes(again.text, 'allow_duplicate')
  // Un altro piano, lo stesso giorno: va
  assert(!(await call(db, 'log_maintenance', { ...args, plan_id: id('202'), contractor_reference: 'FdL 486', document_ids: [fdlUrl(GF2, 486)] })).isError)
  // Lo stesso piano il giorno dopo... è nel futuro: rifiutato per quello
  assertStringIncludes((await call(db, 'log_maintenance', { ...args, performed_at: '2026-12-10' })).text, 'nel futuro')
  // Lo stesso piano il giorno prima: va
  assert(!(await call(db, 'log_maintenance', { ...args, performed_at: '2026-12-08' })).isError)
  // Con allow_duplicate: va
  assert(!(await call(db, 'log_maintenance', { ...args, allow_duplicate: true })).isError)
  assertEquals(db.rows('maintenance_logs').length, 4)
})

Deno.test('Doppione senza piano: stessa macchina, stesso titolo, stesso giorno', async () => {
  const db = new FakeDb(ADMIN, seed())
  const args = { machine_id: GF3, title: 'Pulizia condensatore', performed_at: '2026-12-09T09:00' }
  const first = await call(db, 'log_maintenance', args)
  assert(!first.isError, first.text)
  assertEquals(first.json!().tipo, 'straordinaria')
  const again = await call(db, 'log_maintenance', { ...args, title: 'pulizia  CONDENSATORE', performed_at: '2026-12-09' })
  assert(again.isError)
  assertStringIncludes(again.text, 'Già registrato il 09/12/2026')
  // Su un'altra macchina è un altro intervento
  assert(!(await call(db, 'log_maintenance', { ...args, machine_id: GF2 })).isError)
})

Deno.test('Intervento straordinario: niente notifica, niente piano toccato, niente biblioteca senza PDF', async () => {
  const db = new FakeDb(ADMIN, seed())
  const r = await call(db, 'log_maintenance', {
    machine_id: GF2, component_id: id('502'), title: 'Sostituito pressostato di alta', report_id: 'TK-26343-02',
    duration_minutes: 45, parts_replaced: 'Pressostato Danfoss KP5', performed_at: '2026-12-09T10:15',
  })
  assert(!r.isError, r.text)
  const out = r.json!()
  assertEquals([out.tipo, out.pezzo, out.segnalazione, out.minuti, out.effetti], ['straordinaria', 'Compressore 1', 'TK-26343-02', 45, undefined])
  const l = db.rows('maintenance_logs')[0]
  assertEquals([l.report_id, l.is_external, l.contractor_name, l.performed_at], [id('702'), false, null, '2026-12-09T09:15:00.000Z'])
  assertEquals(db.rows('notifications').length, 0)
  assertEquals(db.invoked.length, 0)
})

Deno.test('Piano, pezzo, segnalazione e documenti devono essere della stessa macchina e della stessa org', async () => {
  const db = new FakeDb(ADMIN, seed())
  const base = { machine_id: GF1, performed_at: '2026-12-09' }
  const cases: [Row, string][] = [
    [{ plan_id: id('201') }, 'non è di «Gruppo Frigo 1»'],
    [{ plan_id: id('901') }, 'Piano non trovato'], // altra org: la RLS non lo fa vedere
    [{ plan_id: 'F-GAS' }, 'plan_id non valido'],
    [{ title: 'X', component_id: id('502') }, 'Il pezzo non è di questa macchina'],
    [{ title: 'X', report_id: 'TK-26343-02' }, 'non è di «Gruppo Frigo 1»'],
    [{ title: 'X', report_id: 'TK-00000-00' }, 'Segnalazione non trovata'],
    [{ title: 'X', document_ids: [fdlUrl(GF2, 485)] }, 'Documento non trovato'],
    [{ title: 'X', document_ids: [`${STORAGE}/machines/${GF1}/docs/1-rumore.mp4`] }, 'solo PDF e foto'],
    [{ machine_id: OTHER_ORG_MACHINE, title: 'X' }, 'Macchina non trovata'],
    [{ title: '  ' }, 'Serve title'],
    [{}, 'Serve title'],
    [{ title: 'X', contractor_name: 'Proservice', is_external: false }, 'solo per una ditta esterna'],
    [{ title: 'X', is_external: true }, 'serve contractor_name'],
    [{ title: 'X', performed_at: '2026-12-10' }, 'nel futuro'],
    [{ title: 'X', performed_at: '9 dicembre' }, 'Data non valida'],
  ]
  for (const [args, expected] of cases) {
    const r = await call(db, 'log_maintenance', { ...base, ...args })
    assert(r.isError, `doveva fallire: ${JSON.stringify(args)}`)
    assertStringIncludes(r.text, expected, JSON.stringify(args))
  }
  assertEquals(db.rows('maintenance_logs').length, 0)
  assertEquals(db.rows('notifications').length, 0)
})

Deno.test('Oggi senza ora, prima di mezzogiorno: adesso, non nel futuro', async () => {
  const db = new FakeDb(ADMIN, seed())
  const handler = createMcpHandler(() => buildServer(db.client() as never, db.me, { now: () => new Date('2026-12-09T07:40:00Z') }))
  const res = await handler.fetch(new Request('http://localhost/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'log_maintenance', arguments: { machine_id: GF3, title: 'Controllo livello olio', performed_at: '2026-12-09' } } }),
  }))
  assertMatch(await res.text(), /"registrato\\":true/)
  assertEquals(db.rows('maintenance_logs')[0].performed_at, '2026-12-09T07:40:00.000Z')
})

Deno.test('Permessi: l\'operatore non vede log_maintenance; il tecnico sì', async () => {
  const op = new FakeDb({ ...ADMIN, id: 'u-luca', name: 'Luca', role: 'operatore' }, seed())
  const list = await call(op, 'tools/list', {})
  const names = (list.msg.result.tools as { name: string }[]).map(t => t.name)
  assert(!names.includes('log_maintenance'))
  assert(names.includes('list_maintenance_history'))
  const r = await call(op, 'log_maintenance', { machine_id: GF1, title: 'X' })
  assert(r.isError)
  assertEquals(op.rows('maintenance_logs').length, 0)

  const tec = new FakeDb({ ...ADMIN, id: 'u-marco', name: 'Marco', role: 'tecnico' }, seed())
  assert(((await call(tec, 'tools/list', {})).msg.result.tools as { name: string }[]).some(t => t.name === 'log_maintenance'))
  const ok = await call(tec, 'log_maintenance', { machine_id: GF1, plan_id: id('102'), performed_at: '2026-12-09' })
  assert(!ok.isError, ok.text)
  assertEquals(tec.rows('maintenance_logs')[0].performed_by_name, 'Marco')
})

Deno.test('Storico: ditta, riferimento, chi l\'ha registrato e documenti collegati', async () => {
  const db = new FakeDb(ADMIN, seed())
  await call(db, 'log_maintenance', {
    machine_id: GF1, plan_id: id('102'), performed_at: '2026-12-09', contractor_name: 'Proservice',
    contractor_reference: 'FdL 488', parts_replaced: 'Kit Qwik-Check WIGAM 12001069', document_ids: [fdlUrl(GF1, 488)],
  })
  const r = await call(db, 'list_maintenance_history', { machine_id: GF1 })
  assert(!r.isError, r.text)
  const [h] = r.json!()
  assertEquals(h.da, 'Proservice (FdL 488)')
  assertEquals([h.ditta, h.rif_ditta, h.registrato_da, h.piano, h.macchina], ['Proservice', 'FdL 488', 'Andrea', 'Test acidità olio compressori', 'Gruppo Frigo 1'])
  assertEquals(h.documenti, [{ nome: 'Proservice FdL 488', tipo: 'pdf', url: fdlUrl(GF1, 488) }])
  assert(h.id)
})
