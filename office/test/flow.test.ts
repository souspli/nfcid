// The office end to end, on a relay started in this process: a tester's sealed form goes in, the
// office's sealed answers come back, and the passport in them is one Souspli accepts. Passports
// are really issued, into a scratch folder, with the realm keys of the machine it runs on.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { verifyPassport } from '../../../souspli/src/shell/credential/passport.js'
import { startRelay, type TestRelay } from '../../../souspli/test/shell/relay-server.js'
import { identityFromKey, newKey, type Identity } from '../identity.js'
import { issuer } from '../issuer.js'
import { Ledger } from '../ledger.js'
import { Office } from '../office.js'
import { addDays } from '../rules.js'
import { admitBundle, buildSealedBundle, buildSealedEvent, cborToJs, hash, jsToCbor, NostrService, NOSTR_ENC_SCHEME, parseBundle, REQUEST_TYPE, requestProgram, toHex, type NostrEvent, type ParsedThingEvent } from '../souspli.js'

const KEYS = join(process.env.MIDDLE_EARTH_DIR ?? join(homedir(), 'nfcid-private', 'middle-earth'), 'keys')
const TRUST = fileURLToPath(new URL('../../trust-test/middle-earth/', import.meta.url))
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Letter {
  type: string
  prog: string
  author: string
  args: any
}

/** Someone with Souspli: sends sealed letters to the office and opens what comes back. */
class Tester {
  readonly id: Identity = identityFromKey(newKey())
  readonly nostr = new NostrService()
  readonly got: Letter[] = []
  constructor(relay: string) {
    this.nostr.setHandler((ev: ParsedThingEvent) => {
      if (!ev.bundle) return
      const r = admitBundle(parseBundle(ev.bundle), { unsealer: this.id.unsealer })
      if (r.status === 'valid' && r.sealed) this.got.push({ type: r.manifest.type, prog: toHex(r.manifest.prog), author: toHex(r.envelope.author.k), args: cborToJs(r.manifest.args) })
    })
    this.nostr.connect(relay)
    this.nostr.subscribe({ id: 't', tags: {}, since: 0 })
  }
  #sent = 0
  async send(office: Identity, args: Record<string, unknown>): Promise<NostrEvent> {
    // Each letter its own second: two identical forms written in one second are one letter,
    // byte for byte, and the office answers a letter once.
    const created = Math.floor(Date.now() / 1000) + this.#sent++
    const tar = await buildSealedBundle(this.id.signer, [office.encKey, this.id.encKey], { program: requestProgram(), type: REQUEST_TYPE, args: jsToCbor(args), created, enc: { e: NOSTR_ENC_SCHEME, ek: this.id.encKey } })
    const event = await buildSealedEvent(tar, Math.floor(Date.now() / 1000))
    const replies = await this.nostr.publishAndWait(event)
    assert.equal(replies[0]?.outcome, 'accepted')
    return event
  }
  /** The office's letters to this tester, once `n` have arrived. */
  async answers(office: Identity, n: number): Promise<Letter[]> {
    for (let i = 0; i < 600; i++) {
      const mine = this.got.filter((l) => l.author === office.address)
      if (mine.length >= n) return mine
      await sleep(100)
    }
    throw new Error(`waited a minute for ${n} letters from the office, have ${this.got.filter((l) => l.author === office.address).length}`)
  }
}

let relay: TestRelay
let dataDir: string
let ledger: Ledger
let office: Office
let today = '2026-12-13'
let relayDown = false
const posted: string[] = []
const officeId = identityFromKey(newKey())
const officeNostr = new NostrService()
const formHash = toHex(hash(requestProgram()))

before(async () => {
  assert.ok(existsSync(KEYS), `no realm keys at ${KEYS}: run zk/authority.sh init`)
  relay = await startRelay()
  dataDir = mkdtempSync(join(tmpdir(), 'office-flow-'))
  symlinkSync(KEYS, join(dataDir, 'keys'))
  ledger = new Ledger(join(dataDir, 'office', 'ledger.json'))
  office = new Office({
    identity: officeId,
    ledger,
    issue: issuer(dataDir),
    post: async (e) => {
      if (relayDown) return false
      posted.push(e.id)
      return (await officeNostr.publishAndWait(e)).some((r) => r.outcome === 'accepted')
    },
    today: () => today,
    log: (l) => { if (process.env.OFFICE_TEST_LOG) console.log(l) }
  })
  let queue: Promise<unknown> = Promise.resolve()
  officeNostr.setHandler((ev) => {
    queue = queue.then(() => office.handle(ev)).then((w) => { if (process.env.OFFICE_TEST_LOG && !w.startsWith("not for")) console.log(w) }, (e) => console.log("ERROR", e.message))
  })
  officeNostr.connect(relay.url)
  officeNostr.subscribe({ id: 'office', tags: {}, since: 0 })
  for (let i = 0; i < 50 && !officeNostr.status().some((s) => s.state === 'open'); i++) await sleep(100)
})

after(async () => {
  officeNostr.disconnect(relay.url)
  await relay.close()
})

const pem = (code: string): Uint8Array => new Uint8Array(Buffer.from(readFileSync(join(TRUST, `csca-${code.toLowerCase()}.pem`), 'utf8').replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, ''), 'base64'))
const b64 = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'base64'))

test('a request is approved, and the passport that comes back is one Souspli accepts', async () => {
  const alice = new Tester(relay.url)
  await sleep(300)
  await alice.send(officeId, { kind: 'new', realm: 'ROH', sex: 'F', age: '30-49' })
  const [form, passport] = await alice.answers(officeId, 2)

  // The form, returned: her answers, and the official section.
  assert.equal(form.prog, formHash)
  assert.deepEqual({ kind: form.args.kind, realm: form.args.realm, sex: form.args.sex, age: form.args.age }, { kind: 'new', realm: 'ROH', sex: 'F', age: '30-49' })
  const o = form.args.official
  assert.equal(o.decision, 'approved')
  assert.equal(o.reference, 'ME-000001')
  assert.equal(o.holder.realm, 'ROH')
  assert.equal(o.holder.sex, 'F')
  assert.equal(o.holder.number, 'RO1000001')
  assert.equal(o.holder.expires, addDays(today, 60))
  assert.match(o.reasons.join(' '), /Valid for 60 days/)

  // The passport, as a separate Passport letter: signed by Rohan's certificate, for that person.
  assert.equal(passport.type, 'passport')
  const anchors = [{ name: 'TEST Rohan', der: pem('ROH') }]
  const input = { dg1: b64(passport.args.dg1), sod: b64(passport.args.sod), dg15: b64(passport.args.dg15) }
  const checked = verifyPassport(input, anchors, Buffer.from(officeId.address, 'hex'), Date.now()) as any
  assert.equal(checked.status, 'verified')
  assert.equal(checked.facts.nationality, 'ROH')
  assert.equal(checked.facts.documentNumber, 'RO1000001')
  assert.equal(checked.facts.surname, o.holder.surname.toUpperCase().replace(/ /g, '<').replace(/</g, ' ').trim())
  assert.equal(checked.facts.expired, false)
  assert.equal((verifyPassport(input, [{ name: 'TEST Gondor', der: pem('GON') }], null, Date.now()) as any).status, 'unverifiable')

  // The reading on her form is the same passport, and its chip signed HER address.
  const reading = JSON.parse(o.reading)
  assert.equal(reading.files.DG1, passport.args.dg1)
  assert.equal(reading.files['EF.SOD'], passport.args.sod)
  const bound = { ...input, aaResponse: new Uint8Array(Buffer.from(reading.chipAuth.aaResponseHex, 'hex')) }
  assert.equal((verifyPassport(bound, anchors, Buffer.from(alice.id.address, 'hex'), Date.now()) as any).facts.chip, 'signed')
  assert.equal((verifyPassport(bound, anchors, Buffer.from(officeId.address, 'hex'), Date.now()) as any).status, 'invalid')

  // The ledger knows who holds what.
  const e = ledger.entries[0]
  assert.equal(e.applicant, alice.id.address)
  assert.deepEqual(e.holder, { realm: 'ROH', sex: 'F', surname: o.holder.surname, given: o.holder.given, born: o.holder.born })
  assert.ok(e.posted.form && e.posted.passport && e.issued)

  // Nobody else can open either letter.
  const eve = new Tester(relay.url)
  await sleep(1000)
  assert.equal(eve.got.length, 0)

  // ── declined: each with its reason, and no passport made ──
  const before = readdirSync(join(dataDir, 'passports')).length
  const declined = async (t: Tester, args: Record<string, unknown>, n: number, why: RegExp): Promise<void> => {
    await t.send(officeId, args)
    const letters = await t.answers(officeId, n)
    const f = letters[n - 1]
    assert.equal(f.prog, formHash)
    assert.equal(f.args.official.decision, 'declined', JSON.stringify(f.args))
    assert.match(f.args.official.reasons.join(' '), why)
    assert.equal(f.args.official.holder, undefined)
    assert.equal(f.args.official.reading, undefined)
  }
  await declined(alice, { kind: 'new', realm: 'MOR', sex: 'M', age: '18-29' }, 3, /Mordor/)
  await declined(alice, { kind: 'new', realm: 'SHR', sex: 'M', age: '18-29', official: { decision: 'approved' } }, 4, /For official use only/)
  await declined(alice, { kind: 'renewal', renews: 'RO1000001' }, 5, /can be renewed from/)
  await declined(eve, { kind: 'renewal', renews: 'RO1000001' }, 1, /issued you no passport/)
  assert.equal(readdirSync(join(dataDir, 'passports')).length, before)

  // ── renewal, near the end: the same person, a new number ──
  today = addDays(today, 50)
  await alice.send(officeId, { kind: 'renewal', renews: 'RO1000001' })
  const renewed = (await alice.answers(officeId, 7))[5].args.official
  assert.equal(renewed.decision, 'approved')
  assert.deepEqual({ ...renewed.holder, number: 0, expires: 0 }, { ...o.holder, number: 0, expires: 0 })
  assert.equal(renewed.holder.number, 'RO1000002')
  assert.equal(renewed.holder.expires, addDays(today, 60))
  assert.match(renewed.reasons.join(' '), /replaces RO1000001/)
  assert.equal(ledger.people(), 1)
  assert.equal(ledger.passports(), 2)

  // ── three people an applicant; an expired one on request; then no more ──
  await alice.send(officeId, { kind: 'new', realm: 'SHR', sex: 'M', age: 'under-18' })
  await alice.send(officeId, { kind: 'new', realm: 'ERB', sex: 'M', age: '70-plus', expired: true })
  const more = await alice.answers(officeId, 11)
  const expired = more[9].args.official
  assert.equal(expired.decision, 'approved')
  assert.ok(expired.holder.expires < today)
  const old = more[10].args
  assert.equal((verifyPassport({ dg1: b64(old.dg1), sod: b64(old.sod) }, [{ name: 'TEST Erebor', der: pem('ERB') }], null, Date.now()) as any).facts.expired, true)
  await declined(alice, { kind: 'new', realm: 'GON', sex: 'F', age: '18-29' }, 12, /most one applicant may hold/)
  assert.equal(ledger.people(alice.id.address), 3)
})

test('a stop between issuing and posting loses nothing and issues nothing twice', async () => {
  const bob = new Tester(relay.url)
  await sleep(300)
  relayDown = true
  const event = await bob.send(officeId, { kind: 'new', realm: 'GON', sex: 'M', age: '50-69' })
  for (let i = 0; i < 300 && !ledger.entries.some((e) => e.applicant === bob.id.address && e.issued); i++) await sleep(100)
  const entry = ledger.entries.find((e) => e.applicant === bob.id.address)!
  assert.ok(entry.issued)
  assert.deepEqual(entry.posted, {})
  const files = readdirSync(join(dataDir, 'passports')).length

  // A new office, from the ledger on disk, as after a restart.
  relayDown = false
  const again = new Office({ ...office.d, ledger: new Ledger(ledger.file) })
  await again.resume()
  await again.resume()
  const letters = await bob.answers(officeId, 2)
  await sleep(500)
  assert.equal(bob.got.filter((l) => l.author === officeId.address).length, 2)
  assert.equal(letters[0].args.official.holder.number, entry.number)
  assert.equal(readdirSync(join(dataDir, 'passports')).length, files)

  // The same request arriving again is the same request.
  const n = again.d.ledger.entries.length
  const { parseThingEvent } = await import('../../../souspli/src/shell/nostr/event.js')
  assert.match(await again.handle(parseThingEvent(event, 64 * 1024) as ParsedThingEvent), /^seen: ME-/)
  assert.equal(again.d.ledger.entries.length, n)
  await sleep(500)
  assert.equal(bob.got.filter((l) => l.author === officeId.address).length, 2)
})
