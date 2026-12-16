// deno test supabase/functions/mcp/server.test.ts
//
// log_maintenance e update_maintenance_log chiamati come li chiama Claude:
// una richiesta MCP (tools/call) al vero handler, con un Supabase finto in
// memoria al posto del database. Il finto fa quello che conta qui: la RLS
// di lettura per org e quella di modifica (mlogs_update: tecnici e admin),
// la RPC create_maintenance_log (028), insert e update, la funzione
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
  updates: { table: string; patch: Row; rows: number }[] = []
  // Tabelle su cui la RLS di modifica non lascia passare nessuna riga.
  denyUpdate = new Set<string>()
  // Tabelle su cui l'insert fallisce (rete, policy).
  failInsert = new Set<string>()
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
          // Colonna della 068, NOT NULL DEFAULT '{}'
          extra_data: {},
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

// Una colonna o un campo JSON come lo scrive PostgREST: «extra_data->origin->>thread_ref».
function field(r: Row, c: string): any {
  const [col, ...path] = c.split(/->>?/)
  let v = r[col]
  for (const k of path) v = v && typeof v === 'object' ? v[k] : undefined
  return v
}

// ilike di PostgREST: * e % qualsiasi testo, senza maiuscole.
const likeRe = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*')}$`, 'i')

class FakeQuery {
  private filters: ((r: Row) => boolean)[] = []
  private sorts: [string, boolean][] = []
  private max?: number
  private op: 'select' | 'insert' | 'update' = 'select'
  private payload: Row | Row[] | null = null
  private cols = '*'
  private one: 'single' | 'maybe' | null = null
  constructor(private db: FakeDb, private table: string) {}
  select(cols = '*') { this.cols = cols; return this }
  insert(p: Row | Row[]) { this.op = 'insert'; this.payload = p; return this }
  update(p: Row) { this.op = 'update'; this.payload = p; return this }
  eq(c: string, v: unknown) { this.filters.push(r => field(r, c) === v); return this }
  is(c: string, v: null) { this.filters.push(r => (field(r, c) ?? null) === v); return this }
  in(c: string, vs: unknown[]) { this.filters.push(r => vs.includes(field(r, c))); return this }
  ilike(c: string, pattern: string) { this.filters.push(r => likeRe(pattern).test(String(field(r, c) ?? ''))); return this }
  // Solo la forma usata dal server: «col.ilike.*testo*,col2.ilike.*testo*».
  or(expr: string) {
    const parts = expr.split(',').map(x => x.match(/^(\w+)\.ilike\.(.*)$/)!)
    this.filters.push(r => parts.some(([, c, pattern]) => likeRe(pattern).test(String(r[c] ?? ''))))
    return this
  }
  gte(c: string, v: string) { this.filters.push(r => field(r, c) >= v); return this }
  lt(c: string, v: string) { this.filters.push(r => field(r, c) < v); return this }
  order(c: string, o: { ascending?: boolean } = {}) { this.sorts.push([c, o.ascending !== false]); return this }
  limit(n: number) { this.max = n; return this }
  maybeSingle() { this.one = 'maybe'; return this.exec() }
  single() { this.one = 'single'; return this.exec() }
  then<A, B>(ok: (v: { data: any; error: any }) => A, ko?: (e: unknown) => B) { return this.exec().then(ok, ko) }

  private exec(): Promise<{ data: any; error: any }> {
    const db = this.db
    if (this.op === 'insert') {
      const many = Array.isArray(this.payload)
      const rows: Row[] = (many ? this.payload as Row[] : [this.payload as Row])
        .map(p => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...p }))
      if (rows.some(row => row.org_id !== db.me.org_id)) return Promise.resolve({ data: null, error: { message: 'violates row-level security policy' } })
      if (db.failInsert.has(this.table)) return Promise.resolve({ data: null, error: { message: `insert su ${this.table} rifiutato` } })
      for (const row of rows) {
        // Trigger trg_set_report_display_id (049): il codice lo dà il database.
        if (this.table === 'reports' && !row.display_id) {
          const n = db.rows('reports').filter(x => String(x.display_id).startsWith('TK-26348-')).length + 1
          row.display_id = `TK-26348-${String(n).padStart(2, '0')}`
        }
        db.rows(this.table).push(row)
      }
      return Promise.resolve({ data: many ? rows : rows[0], error: null })
    }
    let rows = db.visible(this.table).filter(r => this.filters.every(f => f(r)))
    if (this.op === 'update') {
      // RLS di modifica (mlogs_update e simili): tecnici e admin della
      // propria org. Le righe escluse non cambiano, senza errore.
      if (!['admin', 'tecnico'].includes(db.me.role) || db.denyUpdate.has(this.table)) rows = []
      for (const r of rows) Object.assign(r, this.payload)
      db.updates.push({ table: this.table, patch: this.payload as Row, rows: rows.length })
      if (this.one) return Promise.resolve({ data: rows[0] ? { ...rows[0] } : null, error: null })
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
      { id: id('701'), display_id: 'TK-26343-01', title: 'Allarme alta pressione', machine_id: GF1, machine: 'Gruppo Frigo 1', org_id: ORG,
        status: 'aperta', severity: 'alta', created_by: 'u-luca', created_by_name: 'Luca Neri', assigned_to: null, assigned_to_name: null,
        description: 'Il gruppo va in blocco per alta pressione', created_at: '2026-12-09T06:30:00Z' },
      { id: id('702'), display_id: 'TK-26343-02', title: 'Perdita acqua', machine_id: GF2, machine: 'Gruppo Frigo 2', org_id: ORG,
        status: 'assegnata', severity: 'media', created_by: 'u-luca', created_by_name: 'Luca Neri', assigned_to: 'u-marco', assigned_to_name: 'Marco Bianchi',
        description: 'Gocciola acqua sotto il condensatore', created_at: '2026-12-09T07:00:00Z' },
      // Come le crea il modulo dell'app: solo il nome della macchina, machine_id vuoto.
      { id: id('703'), display_id: 'TK-26340-01', title: 'Cinghia rumorosa', machine_id: null, machine: 'Gruppo Frigo 3', org_id: ORG,
        status: 'in_lavorazione', severity: 'bassa', created_by: 'u-marco', created_by_name: 'Marco Bianchi', assigned_to: 'u-marco', assigned_to_name: 'Marco Bianchi',
        description: 'Fischia all\'avvio', created_at: '2026-12-06T09:00:00Z' },
    ],
    // Andrea admin, Marco e Giulia tecnici, Luca operatore; Paolo disattivato; Sara di un'altra org.
    users: [
      { id: 'u-andrea', name: 'Andrea', email: 'andrea@amarcord.it', role: 'admin', status: 'active', org_id: ORG },
      { id: 'u-marco', name: 'Marco Bianchi', email: 'marco.bianchi@amarcord.it', role: 'tecnico', status: 'active', org_id: ORG },
      { id: 'u-giulia', name: 'Giulia Verdi', email: 'giulia.verdi@amarcord.it', role: 'tecnico', status: 'active', org_id: ORG },
      { id: 'u-luca', name: 'Luca Neri', email: 'luca.neri@amarcord.it', role: 'operatore', status: 'active', org_id: ORG },
      { id: 'u-paolo', name: 'Paolo Rossi', email: 'paolo.rossi@amarcord.it', role: 'tecnico', status: 'disabled', org_id: ORG },
      { id: 'u-sara', name: 'Sara Blu', email: 'sara@altra.it', role: 'admin', status: 'active', org_id: 'org-altra' },
    ],
    comments: [
      { id: id('801'), report_id: id('702'), text: 'Ho chiamato Proservice', user_id: 'u-giulia', user_name: 'Giulia Verdi', user_role: 'tecnico',
        kind: 'chat', org_id: ORG, created_at: '2026-12-09T07:30:00Z' },
    ],
    activities: [],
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

// ── update_maintenance_log: completare dopo un intervento registrato ──

const RICEVUTA = {
  type: 'pdf', category: 'certificato', name: 'Ricevuta Banca Dati F-GAS',
  url: `${STORAGE}/machines/${GF1}/docs/176540-Ricevuta_FGAS.pdf`, uploaded_at: '2026-12-11T09:00:00Z',
}
const TARGHETTA = {
  type: 'image', category: 'foto', name: 'Targhetta compressore',
  url: `${STORAGE}/machines/${GF1}/docs/176541-targhetta.jpg`, uploaded_at: '2026-12-11T09:05:00Z',
}

/** Il controllo F-GAS di Proservice del 9/12, registrato col suo foglio; poi arrivano ricevuta e foto. */
async function fgasLogged() {
  const db = new FakeDb(ADMIN, seed())
  const r = await call(db, 'log_maintenance', {
    machine_id: GF1, plan_id: id('101'), performed_at: '2026-12-09',
    contractor_name: 'Proservice', contractor_reference: 'FdL 487', document_ids: [fdlUrl(GF1, 487)],
  })
  assert(!r.isError, r.text)
  // Caricate dopo con upload_document
  db.rows('machines').find(m => m.id === GF1)!.attachments.push({ ...RICEVUTA }, { ...TARGHETTA })
  return { db, logId: r.json!().id as string, log: () => db.rows('maintenance_logs').find(l => l.id === r.json!().id)! }
}

const logUpdates = (db: FakeDb) => db.updates.filter(u => u.table === 'maintenance_logs')

Deno.test('Ricevuta F-GAS arrivata dopo: si collega all\'intervento già registrato', async () => {
  const { db, logId, log } = await fgasLogged()
  const before = { ...log() }
  const reindexBefore = db.invoked.length
  const notifsBefore = db.rows('notifications').length

  const r = await call(db, 'update_maintenance_log', { log_id: logId, add_document_ids: [RICEVUTA.url] })
  assert(!r.isError, r.text)
  const out = r.json!()
  assertEquals(out.aggiornato, true)
  assertEquals([out.id, out.macchina, out.machine_id, out.giorno, out.titolo], [logId, 'Gruppo Frigo 1', GF1, '2026-12-09', 'Controllo perdite F-GAS'])
  assertEquals(out.campi_cambiati, ['media'])
  assertEquals([out.ditta, out.riferimento], ['Proservice', 'FdL 487'])
  assertEquals(out.documenti_aggiunti, [{ nome: 'Ricevuta Banca Dati F-GAS', tipo: 'pdf', url: RICEVUTA.url }])
  assertEquals(out.documenti_collegati.map((d: Row) => d.nome), ['Proservice FdL 487', 'Ricevuta Banca Dati F-GAS'])
  assertEquals(out.effetti, { biblioteca: 'aggiornata' })

  const l = log()
  // Il foglio della ditta resta com'era; la ricevuta si accoda e dice chi l'ha messa
  assertEquals(l.media[0], before.media[0])
  assertEquals(l.media[1], { type: 'pdf', url: RICEVUTA.url, name: 'Ricevuta Banca Dati F-GAS', user_id: 'u-andrea', user_name: 'Andrea', created_at: NOW.toISOString() })
  // Data, piano, titolo, pezzo: intatti
  assertEquals([l.performed_at, l.plan_id, l.title, l.component_id, l.type], [before.performed_at, before.plan_id, before.title, before.component_id, before.type])
  // In cronologia, come una correzione dall'app
  assertEquals(l.extra_data.history, [{ detail: 'Allegati aggiunti: Ricevuta Banca Dati F-GAS', user_id: 'u-andrea', user_name: 'Andrea', created_at: NOW.toISOString(), via: 'mcp' }])
  // La biblioteca della macchina si rilancia; nessuna notifica
  assertEquals(db.invoked.slice(reindexBefore).map(i => [i.fn, i.body.machine_id]), [['ingest-knowledge', GF1]])
  assertEquals(db.rows('notifications').length, notifsBefore)

  // Ripetuta: già collegata, niente UPDATE (idempotente)
  const again = await call(db, 'update_maintenance_log', { log_id: logId, add_document_ids: [RICEVUTA.url] })
  assertEquals(again.json!().aggiornato, false)
  assertEquals(logUpdates(db).length, 1)
})

Deno.test('Documento già collegato: aggiornato false col motivo, niente UPDATE', async () => {
  const { db, logId } = await fgasLogged()
  const reindexBefore = db.invoked.length
  const same = await call(db, 'update_maintenance_log', { log_id: logId, add_document_ids: [fdlUrl(GF1, 487)] })
  assert(!same.isError, same.text)
  assertEquals(same.json!(), {
    aggiornato: false, motivo: 'documenti già collegati', id: logId, macchina: 'Gruppo Frigo 1', machine_id: GF1,
    giorno: '2026-12-09', titolo: 'Controllo perdite F-GAS',
    documenti_collegati: [{ nome: 'Proservice FdL 487', tipo: 'pdf', url: fdlUrl(GF1, 487) }],
  })
  // Niente da passare, o gli stessi valori: nessun campo da cambiare
  assertEquals((await call(db, 'update_maintenance_log', { log_id: logId })).json!().motivo, 'nessun campo da cambiare')
  assertEquals((await call(db, 'update_maintenance_log', { log_id: logId, contractor_name: ' Proservice ', contractor_reference: 'FdL 487' })).json!().motivo, 'nessun campo da cambiare')
  assertEquals((await call(db, 'update_maintenance_log', { log_id: logId, add_document_ids: [fdlUrl(GF1, 487)], parts_replaced: '' })).json!().motivo,
    'documenti già collegati; nessun campo da cambiare')
  assertEquals(logUpdates(db).length, 0)
  assertEquals(db.invoked.length, reindexBefore)
})

Deno.test('Documento di un\'altra macchina o non ammesso: errore, intervento intatto', async () => {
  const { db, logId, log } = await fgasLogged()
  const media = structuredClone(log().media)
  const cases: [Row, string][] = [
    [{ add_document_ids: [fdlUrl(GF2, 485)] }, 'Documento non trovato tra quelli di questa macchina'],
    // Anche insieme a uno buono: o tutti o niente
    [{ add_document_ids: [RICEVUTA.url, fdlUrl(GF2, 485)] }, 'Documento non trovato'],
    [{ add_document_ids: [`${STORAGE}/machines/${GF1}/docs/1-rumore.mp4`] }, 'solo PDF e foto'],
  ]
  for (const [args, expected] of cases) {
    const r = await call(db, 'update_maintenance_log', { log_id: logId, ...args })
    assert(r.isError, `doveva fallire: ${JSON.stringify(args)}`)
    assertStringIncludes(r.text, expected)
  }
  assertEquals(log().media, media)
  assertEquals(logUpdates(db).length, 0)
})

Deno.test('Ditta senza contractor_name: errore; con il nome l\'intervento diventa esterno', async () => {
  const db = new FakeDb(ADMIN, seed())
  const reg = await call(db, 'log_maintenance', { machine_id: GF3, title: 'Ricarica gas R407C', performed_at: '2026-12-09T10:00' })
  assert(!reg.isError, reg.text)
  const logId = reg.json!().id

  const r = await call(db, 'update_maintenance_log', { log_id: logId, contractor_reference: 'DDT 1204' })
  assert(r.isError)
  assertStringIncludes(r.text, 'serve contractor_name')
  assertEquals(logUpdates(db).length, 0)
  const l = db.rows('maintenance_logs')[0]
  assertEquals([l.is_external, l.contractor_name, l.contractor_reference], [false, null, null])

  const ok = await call(db, 'update_maintenance_log', { log_id: logId, contractor_name: 'Frigoservice', contractor_reference: 'DDT 1204' })
  assert(!ok.isError, ok.text)
  const out = ok.json!()
  assertEquals(out.campi_cambiati, ['is_external', 'contractor_name', 'contractor_reference'])
  assertEquals([out.ditta, out.riferimento], ['Frigoservice', 'DDT 1204'])
  assertEquals([l.is_external, l.contractor_name, l.contractor_reference], [true, 'Frigoservice', 'DDT 1204'])
  assertEquals(l.extra_data.history[0].detail, 'Ditta: — → «Frigoservice» · Rif.: — → «DDT 1204» · Segnato come intervento di ditta esterna')
})

Deno.test('Correggere i testi: cambia solo quello che si passa, il riferimento si fonde con la ditta che c\'è', async () => {
  const { db, logId, log } = await fgasLogged()
  log().parts_replaced = 'Kit Qwik-Check WIGAM 12001069'
  const reindexBefore = db.invoked.length
  const r = await call(db, 'update_maintenance_log', {
    log_id: logId, contractor_reference: 'FdL 487/A', description: '  Nessuna perdita rilevata  ', duration_minutes: 90, parts_replaced: ' ',
  })
  assert(!r.isError, r.text)
  const out = r.json!()
  assertEquals(out.campi_cambiati, ['description', 'parts_replaced', 'duration_minutes', 'contractor_reference'])
  assertEquals([out.ditta, out.riferimento, out.documenti_aggiunti], ['Proservice', 'FdL 487/A', undefined])
  const l = log()
  assertEquals([l.description, l.parts_replaced, l.duration_minutes, l.contractor_name, l.contractor_reference, l.is_external],
    ['Nessuna perdita rilevata', null, 90, 'Proservice', 'FdL 487/A', true])
  assertEquals(l.media.length, 1)
  assertEquals(l.extra_data.history[0].detail,
    'Cosa è stato fatto: — → «Nessuna perdita rilevata» · Ricambi: «Kit Qwik-Check WIGAM 12001069» → — · Rif.: «FdL 487» → «FdL 487/A» · Durata: — → 1h 30min')
  // Testo che l'assistente legge: la biblioteca si rilancia
  assertEquals(db.invoked.length, reindexBefore + 1)
  assertEquals(logUpdates(db)[0].patch.performed_at, undefined)
})

Deno.test('Una foto aggiunta: niente biblioteca; senza la 068 si aggiorna lo stesso, senza cronologia', async () => {
  const { db, logId, log } = await fgasLogged()
  delete log().extra_data
  const reindexBefore = db.invoked.length
  const r = await call(db, 'update_maintenance_log', { log_id: logId, add_document_ids: [TARGHETTA.url] })
  assert(!r.isError, r.text)
  const out = r.json!()
  assertEquals(out.documenti_aggiunti, [{ nome: 'Targhetta compressore', tipo: 'foto', url: TARGHETTA.url }])
  assertStringIncludes(out.effetti.cronologia, 'migration 068')
  assertEquals(out.effetti.biblioteca, undefined)
  assertEquals(db.invoked.length, reindexBefore)
  assertEquals(log().media[1].type, 'photo')
  assertEquals('extra_data' in logUpdates(db)[0].patch, false)
})

Deno.test('update_maintenance_log: id, org, campi esclusi, permessi', async () => {
  const { db, logId } = await fgasLogged()
  db.rows('maintenance_logs').push({ id: id('9901'), machine_id: OTHER_ORG_MACHINE, title: 'Altrui', org_id: 'org-altra', media: [], performed_at: '2026-12-01T11:00:00Z' })
  const cases: [Row, string][] = [
    [{ log_id: 'FdL 487', description: 'x' }, 'log_id non valido'],
    [{ log_id: id('9999'), description: 'x' }, 'Intervento non trovato'],
    [{ log_id: id('9901'), description: 'x' }, 'Intervento non trovato'], // altra org: la RLS non lo fa vedere
  ]
  for (const [args, expected] of cases) {
    const r = await call(db, 'update_maintenance_log', args)
    assert(r.isError, `doveva fallire: ${JSON.stringify(args)}`)
    assertStringIncludes(r.text, expected)
  }
  // Un nome vuoto non toglie la ditta che c'è
  const blank = await call(db, 'update_maintenance_log', { log_id: logId, contractor_name: '  ', description: 'x' })
  assert(!blank.isError, blank.text)
  assertEquals([blank.json!().ditta, blank.json!().campi_cambiati], ['Proservice', ['description']])

  // Data, macchina, piano, pezzo e titolo non si cambiano qui
  for (const k of ['performed_at', 'machine_id', 'plan_id', 'component_id', 'title']) {
    const r = await call(db, 'update_maintenance_log', { log_id: logId, [k]: k === 'performed_at' ? '2026-12-08' : GF2 })
    assert(r.isError, `doveva rifiutare ${k}`)
    assertStringIncludes(r.text, k)
  }

  // L'operatore non lo vede; se la RLS non lascia passare l'UPDATE, lo dice
  const op = new FakeDb({ ...ADMIN, id: 'u-luca', name: 'Luca', role: 'operatore' }, seed())
  const names = ((await call(op, 'tools/list', {})).msg.result.tools as { name: string }[]).map(t => t.name)
  assert(!names.includes('update_maintenance_log'))
  assert((await call(op, 'update_maintenance_log', { log_id: logId, description: 'x' })).isError)

  db.denyUpdate.add('maintenance_logs')
  const denied = await call(db, 'update_maintenance_log', { log_id: logId, add_document_ids: [RICEVUTA.url] })
  assert(denied.isError)
  assertStringIncludes(denied.text, 'Intervento non aggiornato: il tuo ruolo non lo consente')
})

Deno.test('get_machine: gli ultimi interventi hanno l\'id da passare a update_maintenance_log', async () => {
  const { db, logId } = await fgasLogged()
  const r = await call(db, 'get_machine', { machine_id: GF1 })
  assert(!r.isError, r.text)
  const [last] = r.json!().ultimi_interventi
  assertEquals([last.id, last.titolo, last.da], [logId, 'Controllo perdite F-GAS', 'Proservice'])
  const ok = await call(db, 'update_maintenance_log', { log_id: last.id, add_document_ids: [RICEVUTA.url] })
  assertEquals(ok.json!().aggiornato, true)
})

// ── Segnalazioni da email e messaggi (v5.53) ──────────────────────────
// Il caso: Proservice scrive per email sui gruppi frigo. Andrea (admin)
// chiede a Claude di aprire il ticket o di aggiornare quello che c'è;
// Marco ce l'ha in carico, Luca l'ha aperto, Giulia ha scritto in chat ed
// era in copia sull'email.

const PROSERVICE_MAIL = {
  from: 'Proservice Assistenza <assistenza@proservice.it>',
  subject: 'Blocco compressore 2 GF3',
  sent_at: '2026-12-09T08:14:00+01:00',
  participants: ['andrea@amarcord.it', 'Giulia Verdi <giulia.verdi@amarcord.it>', 'ufficio@proservice.it'],
  thread_ref: 'thread-gf3',
  message_ref: 'msg-gf3-1',
}

const notifsOf = (db: FakeDb) => db.rows('notifications').map(n => [n.type, n.target_user])

Deno.test('Email di Proservice: nuova segnalazione con l\'origine, il codice e gli avvisi', async () => {
  const db = new FakeDb(ADMIN, seed())
  const r = await call(db, 'create_report', {
    title: 'Compressore 2 in blocco', machine_id: GF3, severity: 'alta',
    description: 'Proservice segnala il compressore 2 in blocco per bassa pressione: passano domani.',
    origin: PROSERVICE_MAIL,
  })
  assert(!r.isError, r.text)
  const out = r.json!()
  const row = db.rows('reports').find(x => x.title === 'Compressore 2 in blocco')!
  assertEquals([out.creata, out.codice, out.id], [true, 'TK-26348-01', row.id])
  assertStringIncludes(out.link, `/reports/${row.id}`)
  // Chi la apre da admin ne è responsabile (lib/assignment.js)
  assertEquals([row.status, row.assigned_to, row.assigned_to_name, row.created_by, row.created_by_name], ['assegnata', 'u-andrea', 'Andrea', 'u-andrea', 'Andrea'])
  assertEquals([row.machine, row.machine_id, row.severity, row.type, row.org_id], ['Gruppo Frigo 3', GF3, 'alta', 'correttiva', ORG])
  assertEquals(row.extra_data.source, 'mcp')
  assertEquals(row.extra_data.origin, {
    channel: 'email', from: 'Proservice Assistenza <assistenza@proservice.it>', subject: 'Blocco compressore 2 GF3',
    sent_at: '2026-12-09T07:14:00.000Z', thread_ref: 'thread-gf3', message_ref: 'msg-gf3-1',
    participants: ['assistenza@proservice.it', 'andrea@amarcord.it', 'giulia.verdi@amarcord.it', 'ufficio@proservice.it'],
  })

  // Avvisi: la nuova segnalazione a tutti (per ruolo), Giulia perché era sull'email; Andrea no
  assertEquals(notifsOf(db), [['new_report', null], ['participant_added', 'u-giulia']])
  const [all, giulia] = db.rows('notifications')
  assertEquals([all.title, all.body, all.from_user, all.report_id], ['TK-26348-01 · Compressore 2 in blocco', 'Andrea ha creato una segnalazione alta da email di Proservice Assistenza', 'u-andrea', row.id])
  assertStringIncludes(giulia.body, 'dove eri tra i destinatari')
  assertEquals(out.avvisati.dalle_email, ['Giulia Verdi'])
  assertEquals(out.fuori_manutech, ['assistenza@proservice.it', 'ufficio@proservice.it'])

  // In cronologia: creata, con la macchina e da dove arriva
  const [act] = db.rows('activities')
  assertEquals([act.type, act.report_id, act.user_id, act.org_id], ['created', row.id, 'u-andrea', ORG])
  assertEquals(act.detail, 'Macchinario: Gruppo Frigo 3 · via Claude, da email di Proservice Assistenza <assistenza@proservice.it> del 09/12/2026 08:14, «Blocco compressore 2 GF3»')

  // La stessa conversazione ripassata non apre un secondo ticket
  const again = await call(db, 'create_report', { title: 'Compressore 2 fermo', description: 'idem', machine_id: GF3, origin: PROSERVICE_MAIL })
  assert(again.isError)
  assertStringIncludes(again.text, 'già collegata a TK-26348-01 «Compressore 2 in blocco» (Assegnata)')
  assertEquals(db.rows('reports').length, 4)

  // …e la si ritrova dalla conversazione
  const found = await call(db, 'list_reports', { thread_ref: 'thread-gf3' })
  assertEquals(found.json!().map((x: Row) => x.codice), ['TK-26348-01'])
})

Deno.test('Doppione: stesso titolo aperto sulla stessa macchina, anche sui ticket col solo nome', async () => {
  const db = new FakeDb(ADMIN, seed())
  const dup = await call(db, 'create_report', { title: 'cinghia  RUMOROSA', description: 'fischia', machine_id: GF3 })
  assert(dup.isError)
  assertStringIncludes(dup.text, 'C\'è già la segnalazione aperta TK-26340-01 «Cinghia rumorosa» su Gruppo Frigo 3')
  // Su un'altra macchina è un altro guasto; con allow_duplicate passa anche lì
  assert(!(await call(db, 'create_report', { title: 'Cinghia rumorosa', description: 'fischia', machine_id: GF1 })).isError)
  assert(!(await call(db, 'create_report', { title: 'Cinghia rumorosa', description: 'altra', machine_id: GF3, allow_duplicate: true })).isError)
  assertEquals(db.rows('reports').length, 5)
})

Deno.test('Origine non valida, pezzo di un\'altra macchina, collega sconosciuto: errore, niente scritto', async () => {
  const db = new FakeDb(ADMIN, seed())
  const base = { title: 'Rumore', description: 'x', machine_id: GF1 }
  const cases: [Row, string][] = [
    [{ origin: { ...PROSERVICE_MAIL, sent_at: 'ieri' } }, 'origin.sent_at non valido'],
    [{ origin: { from: '  ' } }, 'origin.from'],
    [{ component_id: id('502') }, 'Il pezzo non è di questa macchina'],
    [{ assign_to: 'Paolo' }, 'Nessun collega «Paolo»'],
    [{ assign_to: 'Marco', supplier: 'Proservice' }, 'non entrambi'],
    [{ machine_id: OTHER_ORG_MACHINE }, 'Macchina non trovata'],
  ]
  for (const [args, msg] of cases) {
    const r = await call(db, 'create_report', { ...base, ...args })
    assert(r.isError, JSON.stringify(args))
    assertStringIncludes(r.text, msg)
  }
  assertEquals([db.rows('reports').length, db.rows('notifications').length, db.rows('activities').length], [3, 0, 0])
})

Deno.test('Operatore: apre la segnalazione (resta aperta, o al tecnico che sceglie) e scrive in chat; lo stato no', async () => {
  const LUCA: Profile = { id: 'u-luca', name: 'Luca Neri', role: 'operatore', org_id: ORG }
  const db = new FakeDb(LUCA, seed())
  const names = ((await call(db, 'tools/list', {})).msg.result.tools as { name: string }[]).map(t => t.name)
  assert(names.includes('create_report') && names.includes('update_report'))
  assert(!names.includes('log_maintenance') && !names.includes('create_machine'))
  assertEquals((await call(db, 'get_me', {})).json!().puo_aprire_segnalazioni, true)

  const r = await call(db, 'create_report', { title: 'Nastro fermo', description: 'Si è fermato il nastro', machine_id: GF1 })
  assert(!r.isError, r.text)
  assertEquals([r.json!().stato, r.json!().assegnata_a], ['aperta', undefined])
  assertEquals(notifsOf(db), [['new_report', null]])

  const toMarco = await call(db, 'create_report', { title: 'Perdita olio', description: 'Macchia sotto il compressore', machine_id: GF2, assign_to: 'marco' })
  assertEquals([toMarco.json!().stato, toMarco.json!().assegnata_a, toMarco.json!().avvisati.assegnatario], ['assegnata', 'Marco Bianchi', 'Marco Bianchi'])
  assertEquals(notifsOf(db).slice(1), [['new_report', null], ['assigned', 'u-marco']])

  const status = await call(db, 'update_report', { report: 'TK-26343-02', status: 'in_lavorazione' })
  assert(status.isError)
  assertStringIncludes(status.text, 'li cambiano tecnici e admin')
  const msg = await call(db, 'update_report', { report: 'TK-26343-02', message: 'Gocciola ancora' })
  assert(!msg.isError, msg.text)
  const c = db.rows('comments').at(-1)!
  assertEquals([c.text, c.user_id, c.user_role, c.kind, c.org_id], ['Gocciola ancora', 'u-luca', 'operatore', 'chat', ORG])
  assertEquals(db.rows('reports').find(x => x.id === id('702'))!.status, 'assegnata')
})

const REPLY_GF2 = {
  from: 'Proservice <assistenza@proservice.it>',
  subject: 'Re: Perdita acqua GF2',
  sent_at: '2026-12-09T10:30:00+01:00',
  participants: ['andrea@amarcord.it', 'marco.bianchi@amarcord.it'],
  thread_ref: 'thread-gf2',
  message_ref: 'msg-gf2-2',
}

Deno.test('Risposta della ditta: in chat con l\'intestazione, avvisati tutti i coinvolti, una volta sola', async () => {
  const db = new FakeDb(ADMIN, seed())
  const args = { report: 'TK-26343-02', message: 'Domani alle 9 Proservice sostituisce la guarnizione del condensatore.', origin: REPLY_GF2 }
  const r = await call(db, 'update_report', args)
  assert(!r.isError, r.text)
  const out = r.json!()
  assertEquals([out.aggiornata, out.messaggio, out.stato, out.cambi], [true, 'pubblicato in chat', 'assegnata', undefined])
  const c = db.rows('comments').at(-1)!
  assertEquals(c.text, '✉️ Da email di Proservice · 09/12/2026 10:30 · «Re: Perdita acqua GF2»\n\nDomani alle 9 Proservice sostituisce la guarnizione del condensatore.')
  assertEquals([c.user_id, c.user_name, c.extra_data.source, c.extra_data.origin.message_ref], ['u-andrea', 'Andrea', 'mcp', 'msg-gf2-2'])

  // Chi l'ha aperta (Luca), chi ce l'ha (Marco), chi ha scritto in chat (Giulia): uno ciascuno
  assertEquals(out.avvisati, ['Luca Neri', 'Marco Bianchi', 'Giulia Verdi'])
  assertEquals(notifsOf(db), [['comment', 'u-luca'], ['comment', 'u-marco'], ['comment', 'u-giulia']])
  assertEquals(db.rows('notifications')[0].body, 'Andrea (da email di Proservice): "Domani alle 9 Proservice sostituisce la guarnizione del condensatore."')
  assertEquals(out.fuori_manutech, ['assistenza@proservice.it'])
  assertEquals(db.rows('activities').map(a => [a.type, a.detail]), [['comment', 'Domani alle 9 Proservice sostituisce la guarnizione del condensatore.']])

  // La stessa email ripassata: niente di nuovo, né in chat né negli avvisi
  const again = await call(db, 'update_report', args)
  assertEquals(again.json!().aggiornata, false)
  assertStringIncludes(again.json!().motivo, 'messaggio già in chat dal ')
  assertStringIncludes(again.json!().motivo, '(stesso message_ref)')
  assertEquals([db.rows('comments').length, db.rows('notifications').length], [2, 3])

  // Ora la conversazione porta al ticket, e non ne apre un altro
  assertEquals((await call(db, 'list_reports', { thread_ref: 'thread-gf2' })).json!().map((x: Row) => x.codice), ['TK-26343-02'])
  const dup = await call(db, 'create_report', { title: 'Perdita condensatore', description: 'x', machine_id: GF2, origin: { ...REPLY_GF2, message_ref: 'msg-gf2-3' } })
  assert(dup.isError)
  assertStringIncludes(dup.text, 'già collegata a TK-26343-02')

  // get_report mostra la chat e da dove arriva il messaggio
  const detail = (await call(db, 'get_report', { report: 'TK-26343-02' })).json!()
  assertEquals(detail.messaggi.map((m: Row) => [m.da, m.thread_ref]), [['Giulia Verdi', undefined], ['Andrea', 'thread-gf2']])
  assertStringIncludes(detail.link, `/reports/${id('702')}`)
})

Deno.test('Chiusura da email: servono causa, azione e ore; una riga sul perché se il guasto si ripete', async () => {
  const s = seed()
  // Stessa macchina, stessa causa, 9 giorni prima: il guasto si ripete
  ;(s.reports as Row[]).push({ id: id('704'), display_id: 'TK-26334-01', title: 'Perdita acqua condensatore', machine_id: GF2, machine: 'Gruppo Frigo 2', org_id: ORG,
    status: 'risolta', closed_at: '2026-11-30T10:00:00Z', closure_cause_code: 'usura', created_at: '2026-11-29T10:00:00Z' })
  const db = new FakeDb(ADMIN, s)
  const closure = { cause_code: 'usura', action_code: 'sostituito', hours: 2, parts: 'Guarnizione condensatore' }
  const email = { ...REPLY_GF2, subject: 'Re: Perdita acqua GF2 - intervento eseguito', message_ref: 'msg-gf2-4' }
  const message = 'Proservice ha sostituito la guarnizione: nessuna perdita dopo 2 ore di prova.'

  const noClosure = await call(db, 'update_report', { report: 'TK-26343-02', status: 'risolta', message, origin: email })
  assertStringIncludes(noClosure.text, 'serve closure')
  const repeat = await call(db, 'update_report', { report: 'TK-26343-02', status: 'risolta', closure, message, origin: email })
  assert(repeat.isError)
  assertStringIncludes(repeat.text, 'Serve una riga sul perché (closure.cause_text): si è già rotto per la stessa causa il 30/11/2026 (TK-26334-01)')
  assertEquals([db.rows('comments').length, db.updates.length], [1, 0])

  const r = await call(db, 'update_report', {
    report: 'TK-26343-02', status: 'risolta', message, origin: email,
    closure: { ...closure, cause_text: 'Guarnizione cotta dal calore: montata quella in Viton' },
  })
  assert(!r.isError, r.text)
  const row = db.rows('reports').find(x => x.id === id('702'))!
  assertEquals([row.status, row.closure_cause_code, row.closure_action_code, row.closure_codes_source, row.closure_hours, row.closure_parts],
    ['risolta', 'usura', 'sostituito', 'manuale', 2, 'Guarnizione condensatore'])
  // Testi come closureTextsForSave: la nota se c'è, se no il pulsante
  assertEquals([row.closure_root_cause, row.closure_action, row.closed_at], ['Guarnizione cotta dal calore: montata quella in Viton', 'Sostituito', NOW.toISOString()])
  assertEquals(r.json!().cambi, ['stato: Assegnata → Completato (Usura · Sostituito · 2h)'])
  // Il messaggio prima del cambio di stato, poi la cronologia
  assertEquals(db.rows('activities').map(a => a.type), ['comment', 'status_change'])
  const st = db.rows('activities')[1]
  assertEquals([st.from_status, st.to_status], ['assegnata', 'risolta'])
  assertStringIncludes(st.detail, 'Chiuso: Usura · Sostituito · 2h · via Claude, da email di Proservice')
  // Un avviso a testa, il cambio di stato col messaggio
  assertEquals(notifsOf(db), [['status_change', 'u-luca'], ['status_change', 'u-marco'], ['status_change', 'u-giulia']])
  assertEquals(db.rows('notifications')[0].body, 'Andrea ha cambiato lo stato a "Completato": "Proservice ha sostituito la guarnizione: nessuna perdita dopo 2 ore di prova."')

  // Già chiusa: la chiusura non si ripete da qui
  const twice = await call(db, 'update_report', { report: 'TK-26343-02', status: 'risolta', closure })
  assertStringIncludes(twice.text, 'già «Completato»')
})

Deno.test('Assegnare, passare a una ditta, archiviare: stato, avvisi e controlli', async () => {
  const db = new FakeDb(ADMIN, seed())
  // Aperta → a Giulia: «assegnata»; Giulia «assegnata a te», Luca il cambio
  const g = await call(db, 'update_report', { report: 'TK-26343-01', assign_to: 'giulia' })
  assert(!g.isError, g.text)
  assertEquals(g.json!().cambi, ['assegnata a Giulia Verdi', 'stato: Aperta → Assegnata'])
  assertEquals(notifsOf(db), [['status_change', 'u-luca'], ['assigned', 'u-giulia']])
  assertEquals(db.rows('notifications')[0].body, 'Andrea ha cambiato lo stato a "Assegnata" e l\'ha assegnata a Giulia Verdi')
  assertEquals(db.rows('activities')[0].detail, 'Giulia Verdi (tecnico) · via Claude')

  // Da Marco a Proservice: lo stato resta, Marco lo sa
  const p = await call(db, 'update_report', { report: 'TK-26343-02', supplier: 'Proservice', severity: 'alta' })
  assert(!p.isError, p.text)
  const row = db.rows('reports').find(x => x.id === id('702'))!
  assertEquals([row.assigned_to, row.assigned_to_name, row.status, row.severity], [null, 'Proservice', 'assegnata', 'alta'])
  assertEquals(notifsOf(db).slice(2), [['status_change', 'u-luca'], ['status_change', 'u-marco'], ['status_change', 'u-giulia']])
  assertEquals(db.rows('notifications')[2].body, 'Andrea l\'ha assegnata a Proservice')
  assertEquals(db.rows('activities').slice(2).map(a => [a.type, a.detail]), [
    ['assigned', 'Fornitore: Proservice · via Claude'], ['edited', 'Gravità: media → alta · via Claude'],
  ])

  // Già così: niente da fare
  const same = await call(db, 'update_report', { report: 'TK-26343-02', supplier: 'Proservice' })
  assertEquals(same.json!().aggiornata, false)

  // Archiviare vuole il motivo, che resta in chat
  const noReason = await call(db, 'update_report', { report: 'TK-26340-01', status: 'chiuso' })
  assertStringIncludes(noReason.text, 'scrivi in message il motivo')
  const closed = await call(db, 'update_report', { report: 'TK-26340-01', status: 'chiuso', message: 'Doppione di TK-26343-01' })
  assert(!closed.isError, closed.text)
  assertEquals(db.rows('reports').find(x => x.id === id('703'))!.status, 'chiuso')

  // Una chiusa non si riassegna senza riaprirla; closure senza «risolta» non vale
  assertStringIncludes((await call(db, 'update_report', { report: 'TK-26340-01', assign_to: 'giulia' })).text, 'riaprila nella stessa chiamata')
  assertStringIncludes((await call(db, 'update_report', { report: 'TK-26343-01', closure: { cause_code: 'usura', action_code: 'pulito', hours: 1 } })).text, 'passa anche status «risolta»')
  assertStringIncludes((await call(db, 'update_report', { report: 'TK-99999-01', message: 'x' })).text, 'non trovata')
  assertStringIncludes((await call(db, 'update_report', { report: 'TK-26343-01', origin: REPLY_GF2 })).text, 'Con origin serve message')
  // Campi sconosciuti: errore, non ignorati
  assert((await call(db, 'update_report', { report: 'TK-26343-01', message: 'x', title: 'nuovo titolo' })).isError)
})

Deno.test('Se il messaggio non passa non cambia niente; se le notifiche falliscono il ticket resta aggiornato', async () => {
  const db = new FakeDb(ADMIN, seed())
  db.failInsert.add('comments')
  const r = await call(db, 'update_report', { report: 'TK-26343-02', status: 'in_lavorazione', message: 'Iniziato' })
  assert(r.isError)
  assertEquals([db.rows('reports').find(x => x.id === id('702'))!.status, db.updates.length], ['assegnata', 0])

  db.failInsert.clear()
  db.failInsert.add('notifications')
  const ok = await call(db, 'update_report', { report: 'TK-26343-02', status: 'in_lavorazione' })
  assert(!ok.isError, ok.text)
  assertEquals(db.rows('reports').find(x => x.id === id('702'))!.status, 'in_lavorazione')
  assertStringIncludes(ok.json!().effetti.notifiche, 'non inviate')
})

Deno.test('Cercare il ticket di un\'email: per macchina anche quelli col solo nome, per parole, per conversazione', async () => {
  const db = new FakeDb(ADMIN, seed())
  assertEquals((await call(db, 'list_reports', { machine_id: GF3 })).json!().map((x: Row) => x.codice), ['TK-26340-01'])
  assertEquals((await call(db, 'list_reports', { query: 'condensatore' })).json!().map((x: Row) => x.codice), ['TK-26343-02'])
  assertEquals((await call(db, 'list_reports', { query: 'TK-26343' })).json!().map((x: Row) => x.codice), ['TK-26343-02', 'TK-26343-01'])
  assertEquals((await call(db, 'list_reports', { thread_ref: 'nessuna' })).json!(), [])
  // get_machine vede anche il ticket col solo nome
  const gf3 = (await call(db, 'get_machine', { machine_id: GF3 })).json!()
  assertEquals(gf3.segnalazioni_aperte.map((x: Row) => x.codice), ['TK-26340-01'])
})

// ── Posizione sulla mappa impianto ─────────────────────────────────────
// Il caso: le macchine della linea lenta Beertec sono in anagrafica ma non
// ancora installate. Andrea chiede a Claude di metterle sulla mappa sui
// punti della legenda del layout Beertec: «Dal layout Beertec», non
// «Confermata», finché nessuno le vede in reparto.

const FILLER = id('41')
function mapSeed() {
  const s = seed() as Record<string, Row[]>
  s.areas = [{ id: id('31'), name: 'Linea Lenta Beertec', sort_order: 6, org_id: ORG }]
  s.machines.push({ id: FILLER, name: 'Monoblocco sciacquatrice-riempitrice-tappatrice Anefill', area_id: id('31'), org_id: ORG, attachments: [],
    map_position: null })
  return s
}
const LEGENDA_7 = { x: 156972.4, y: 108098.6, conf: 'layout', basis: 'Legenda layout Beertec n. 7 – Rinser Filler Capper Seamer' }

Deno.test('update_machine: punto dal layout Beertec, arrotondato, con chi l\'ha scritto; get_machine lo mostra', async () => {
  const db = new FakeDb(ADMIN, mapSeed())
  const r = await call(db, 'update_machine', { machine_id: FILLER, map_position: LEGENDA_7 })
  assert(!r.isError, r.text)
  assertEquals(r.json!().campi, ['map_position'])
  const p = db.rows('machines').find(m => m.id === FILLER)!.map_position
  assertEquals([p.x, p.y, p.conf, p.basis, p.updated_by, p.updated_by_name],
    [156972, 108099, 'layout', LEGENDA_7.basis, 'u-andrea', 'Andrea'])
  assertEquals(p.updated_at, NOW.toISOString())
  const g = (await call(db, 'get_machine', { machine_id: FILLER })).json!()
  assertEquals(g.posizione_mappa, { x: 156972, y: 108099, origine: 'Dal layout Beertec', conf: 'layout', base: LEGENDA_7.basis,
    aggiornata: '2026-12-09', da: 'Andrea' })
  // Senza punto la scheda non ha il campo.
  assertEquals((await call(db, 'get_machine', { machine_id: GF1 })).json!().posizione_mappa, undefined)
})

Deno.test('update_machine: punto fuori planimetria o conf sconosciuta rifiutati, macchina intatta', async () => {
  const db = new FakeDb(ADMIN, mapSeed())
  const far = await call(db, 'update_machine', { machine_id: FILLER, map_position: { ...LEGENDA_7, x: 2_000_000 } })
  assert(far.isError)
  assertStringIncludes(far.text, 'fuori dalla planimetria')
  const bad = await call(db, 'update_machine', { machine_id: FILLER, map_position: { ...LEGENDA_7, conf: 'sicura' } })
  assert(bad.isError)
  const noBasis = await call(db, 'update_machine', { machine_id: FILLER, map_position: { x: 1, y: 2, conf: 'stimata' } })
  assert(noBasis.isError)
  assertEquals(db.rows('machines').find(m => m.id === FILLER)!.map_position, null)
  assertEquals(db.updates.length, 0)
})

Deno.test('update_machine: il punto sostituisce quello di prima, gli altri campi restano', async () => {
  const db = new FakeDb(ADMIN, mapSeed())
  await call(db, 'update_machine', { machine_id: FILLER, map_position: LEGENDA_7, manufacturer: 'Anefill' })
  const moved = await call(db, 'update_machine', { machine_id: FILLER,
    map_position: { x: 157000, y: 108100, conf: 'confermata', basis: 'Vista in reparto il giorno del collaudo' } })
  assert(!moved.isError, moved.text)
  const m = db.rows('machines').find(x => x.id === FILLER)!
  assertEquals([m.map_position.x, m.map_position.conf, m.manufacturer], [157000, 'confermata', 'Anefill'])
})

Deno.test('create_machine: con map_position nasce già sulla mappa', async () => {
  const db = new FakeDb(ADMIN, mapSeed())
  const r = await call(db, 'create_machine', { name: 'Avvolgipallet Atlanta', area: 'Linea Lenta Beertec', manufacturer: 'Atlanta',
    map_position: { x: 161800, y: 88260, conf: 'layout', basis: 'Legenda layout Beertec n. 32 – Manual Pallet Wrapper' } })
  assert(!r.isError, r.text)
  const m = db.rows('machines').find(x => x.name === 'Avvolgipallet Atlanta')!
  assertEquals([m.map_position.x, m.map_position.y, m.map_position.conf], [161800, 88260, 'layout'])
  // Senza punto, come prima: la colonna non viene scritta.
  await call(db, 'create_machine', { name: 'Palletizzatore Anefill', area: 'Linea Lenta Beertec' })
  assert(!('map_position' in db.rows('machines').find(x => x.name === 'Palletizzatore Anefill')!))
})

Deno.test('tools/list: map_position in create_machine e update_machine', async () => {
  const db = new FakeDb(ADMIN, mapSeed())
  const r = await call(db, 'tools/list', {})
  const tools = r.msg.result.tools as { name: string; inputSchema: Row }[]
  for (const name of ['create_machine', 'update_machine']) {
    const props = tools.find(t => t.name === name)!.inputSchema.properties
    assertEquals(props.map_position.properties.conf.enum, ['dwg', 'layout', 'media', 'stimata', 'area', 'confermata'])
  }
})
