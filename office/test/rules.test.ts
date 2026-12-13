// The office's rules: who is approved, who is declined and why, and who gets made.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { decide } from '../decide.js'
import { Ledger, type Entry } from '../ledger.js'
import { makeHolder, pastExpiry } from '../people.js'
import { addDays, AGES, MAX_PEOPLE, MAX_PER_ADDRESS, REALMS } from '../rules.js'

const TODAY = '2026-12-13'
const ALICE = 'a1'.repeat(20)
const BOB = 'b2'.repeat(20)
const ledger = (): Ledger => new Ledger(join(mkdtempSync(join(tmpdir(), 'office-')), 'ledger.json'))
const ask = { kind: 'new', realm: 'SHR', sex: 'F', age: '18-29' }

/** Put an approved passport in the ledger, as the office would. */
function grant(l: Ledger, applicant: string, over: Partial<Entry> = {}): Entry {
  const holder = makeHolder('SHR', 'F', '18-29', l, TODAY)
  const e: Entry = { reference: l.nextReference(), request: String(l.entries.length).padStart(64, '0'), applicant, applicantKey: '00'.repeat(32), decided: TODAY, kind: 'new', asked: ask, decision: 'approved', reasons: [], holder, number: l.nextNumber('SHR'), expires: addDays(TODAY, 60), posted: {}, ...over }
  l.entries.push(e)
  return e
}
const reasons = (d: ReturnType<typeof decide>): string => (d.decision === 'declined' ? d.reasons.join(' | ') : '')

test('a properly filled form is approved', () => {
  const d = decide(ask, ALICE, ledger(), TODAY)
  assert.deepEqual(d, { decision: 'approved', kind: 'new', realm: 'SHR', sex: 'F', age: '18-29', expired: false })
  assert.equal((decide({ ...ask, expired: true }, ALICE, ledger(), TODAY) as any).expired, true)
})

test('the official section must be blank', () => {
  assert.match(reasons(decide({ ...ask, official: { decision: 'approved' } }, ALICE, ledger(), TODAY)), /For official use only/)
  assert.match(reasons(decide({ ...ask, official: '' }, ALICE, ledger(), TODAY)), /For official use only/)
})

test('Mordor, and anything else that is not on the form, is declined', () => {
  assert.match(reasons(decide({ ...ask, realm: 'MOR' }, ALICE, ledger(), TODAY)), /does not issue passports of Mordor/)
  assert.match(reasons(decide({ ...ask, realm: 'CAN' }, ALICE, ledger(), TODAY)), /country must be one of/)
  assert.match(reasons(decide({ ...ask, sex: 'X' }, ALICE, ledger(), TODAY)), /male or female/)
  assert.match(reasons(decide({ ...ask, age: '5' }, ALICE, ledger(), TODAY)), /age must be one of/)
  assert.match(reasons(decide({ realm: 'SHR' }, ALICE, ledger(), TODAY)), /new passport or a renewal/)
  assert.match(reasons(decide('nonsense', ALICE, ledger(), TODAY)), /could not be read/)
  // Every reason at once, not only the first.
  assert.equal((decide({ kind: 'new', realm: 'MOR', sex: 'X', age: '', official: 1 }, ALICE, ledger(), TODAY) as any).reasons.length, 4)
})

test(`an applicant may hold ${MAX_PER_ADDRESS} people, and renewals do not count`, () => {
  const l = ledger()
  for (let i = 0; i < MAX_PER_ADDRESS - 1; i++) grant(l, ALICE)
  const old = grant(l, ALICE, { expires: TODAY })
  grant(l, ALICE, { kind: 'renewal', holder: old.holder, renews: old.number })
  assert.equal(l.people(ALICE), MAX_PER_ADDRESS)
  assert.match(reasons(decide(ask, ALICE, l, TODAY)), /most one applicant may hold/)
  assert.equal(decide(ask, BOB, l, TODAY).decision, 'approved')
})

test(`the office stops at ${MAX_PEOPLE} people`, () => {
  const l = ledger()
  for (let i = 0; i < MAX_PEOPLE - 1; i++) l.entries.push({ reference: 'x', request: `r${i}`, applicant: `${i}`, applicantKey: '', decided: TODAY, kind: 'new', asked: {}, decision: 'approved', reasons: [], posted: {} })
  assert.equal(decide(ask, ALICE, l, TODAY).decision, 'approved')
  grant(l, BOB)
  assert.match(reasons(decide(ask, ALICE, l, TODAY)), new RegExp(`issued all ${MAX_PEOPLE}`))
  // A holder can still renew when the office is full.
  const mine = grant(l, ALICE, { expires: TODAY })
  assert.equal(decide({ kind: 'renewal', renews: mine.number }, ALICE, l, TODAY).decision, 'approved')
})

test('a renewal: by its holder, near its end, once', () => {
  const l = ledger()
  const p = grant(l, ALICE) // expires in 60 days
  const renew = { kind: 'renewal', renews: p.number }
  assert.match(reasons(decide(renew, ALICE, l, TODAY)), /can be renewed from 2027-01-28/)
  assert.match(reasons(decide(renew, ALICE, l, '2027-01-27')), /can be renewed from/)
  const ok = decide(renew, ALICE, l, '2027-01-28')
  assert.equal(ok.decision, 'approved')
  assert.equal((ok as any).of, p)
  assert.equal(decide(renew, ALICE, l, '2027-06-01').decision, 'approved') // long expired: still renewable
  assert.equal(decide({ kind: 'renewal', renews: ` ${p.number!.toLowerCase()} ` }, ALICE, l, '2027-01-28').decision, 'approved')
  // Someone else's, and one that does not exist, get the same answer.
  const notMine = reasons(decide(renew, BOB, l, '2027-01-28'))
  assert.match(notMine, /issued you no passport with the number/)
  assert.equal(reasons(decide({ kind: 'renewal', renews: 'SH1999999' }, BOB, l, '2027-01-28')).replace('SH1999999', p.number!), notMine)
  assert.match(reasons(decide({ kind: 'renewal' }, ALICE, l, TODAY)), /does not give the number/)
  // Once renewed, only the replacement can be renewed.
  const next = grant(l, ALICE, { kind: 'renewal', holder: p.holder, renews: p.number, expires: '2027-03-29' })
  assert.match(reasons(decide(renew, ALICE, l, '2027-03-20')), new RegExp(`already been renewed. Its replacement is ${next.number}`))
  assert.equal(decide({ kind: 'renewal', renews: next.number }, ALICE, l, '2027-03-20').decision, 'approved')
})

test('people: the age asked for, a name nobody has, every country and range', () => {
  const l = ledger()
  const seen = new Set<string>()
  const age = (born: string): number => {
    const [y, m, d] = born.split('-').map(Number)
    const [ty, tm, td] = TODAY.split('-').map(Number)
    return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0)
  }
  for (const realm of Object.keys(REALMS)) {
    for (const [range, [lo, hi]] of Object.entries(AGES)) {
      for (const sex of ['M', 'F'] as const) {
        for (let i = 0; i < 12; i++) {
          const h = makeHolder(realm, sex, range, l, TODAY)
          assert.ok(age(h.born) >= lo && age(h.born) <= hi, `${h.born} is not ${range}`)
          const name = `${h.given} ${h.surname}`
          assert.ok(!seen.has(name), `${name} twice`)
          seen.add(name)
          l.entries.push({ reference: 'x', request: name, applicant: ALICE, applicantKey: '', decided: TODAY, kind: 'new', asked: {}, decision: 'approved', reasons: [], holder: h, posted: {} })
        }
      }
    }
  }
  // The edges of a range, with the dice fixed.
  assert.equal(age(makeHolder('SHR', 'F', '18-29', ledger(), TODAY, { below: () => 0 }).born), 29)
  assert.equal(age(makeHolder('SHR', 'F', '18-29', ledger(), TODAY, { below: (n) => n - 1 }).born), 18)
  assert.ok(pastExpiry(TODAY) < addDays(TODAY, -29))
})

test('the ledger survives being written and read', () => {
  const l = ledger()
  const p = grant(l, ALICE)
  l.save()
  const again = new Ledger(l.file)
  assert.deepEqual(again.byNumber(p.number!), p)
  assert.equal(again.nextReference(), 'ME-000002')
  assert.equal(again.nextNumber('SHR'), 'SH1000002')
  assert.equal(again.nextNumber('GON'), 'GO1000001')
})
