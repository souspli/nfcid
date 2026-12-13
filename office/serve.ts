// The passport office's command line. See office.sh.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { loadOrCreateIdentity } from './identity.js'
import { issuer } from './issuer.js'
import { Ledger } from './ledger.js'
import { blankForm, nameTag, OFFICE_NAME } from './letters.js'
import { Office } from './office.js'
import { isoDate, MAX_PEOPLE, MAX_PER_ADDRESS } from './rules.js'
import { NostrService, type NostrEvent, type ParsedThingEvent } from './souspli.js'

const DATA = process.env.MIDDLE_EARTH_DIR ?? join(homedir(), 'nfcid-private', 'middle-earth')
const DIR = join(DATA, 'office')
const RELAY = process.env.OFFICE_RELAY ?? 'wss://relay.souspli.org'
/** On the first read of a relay, look back this far for requests. */
const FIRST_LOOKBACK_S = 30 * 86_400
/** Each read starts a little before the last one ended: relays order by the poster's clock. */
const OVERLAP_S = 3600

const log = (line: string): void => console.log(`${new Date().toISOString().slice(0, 19)}Z  ${line}`)
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function open() {
  const { identity, created } = loadOrCreateIdentity(join(DIR, 'identity.key'))
  return { identity, created, ledger: new Ledger(join(DIR, 'ledger.json')) }
}

async function connect(nostr: NostrService): Promise<void> {
  nostr.connect(RELAY)
  for (let i = 0; i < 100; i++) {
    if (nostr.status().some((s) => s.state === 'open')) return
    await sleep(100)
  }
  throw new Error(`could not connect to ${RELAY}`)
}

async function post(nostr: NostrService, event: NostrEvent): Promise<boolean> {
  const replies = await nostr.publishAndWait(event)
  for (const r of replies) if (r.outcome !== 'accepted') log(`${r.url}: ${r.outcome}${r.message ? ` (${r.message})` : ''}`)
  return replies.some((r) => r.outcome === 'accepted')
}

/** Read the relay and answer. `forever` false: stop once nothing has arrived for a while. */
async function work(forever: boolean): Promise<void> {
  const { identity, ledger } = open()
  const nostr = new NostrService()
  const office = new Office({ identity, ledger, issue: issuer(DATA), post: (e) => post(nostr, e), today: () => isoDate(new Date()), log })
  log(`${OFFICE_NAME}, 0x${identity.address}, on ${RELAY}. ${ledger.people()} of ${MAX_PEOPLE} people issued.`)

  // One letter at a time: each decision reads what the one before it wrote.
  let queue: Promise<void> = Promise.resolve()
  let last = Date.now()
  nostr.setHandler((ev: ParsedThingEvent) => {
    last = Date.now()
    queue = queue.then(async () => {
      try {
        const what = await office.handle(ev)
        if (!/^(not for|seen:|ignored: not sealed)/.test(what)) log(what)
      } catch (e) {
        log(`error: ${(e as Error).message}`)
      }
      if (ev.event.created_at > ledger.data.readTo) ledger.data.readTo = Math.min(ev.event.created_at, Math.floor(Date.now() / 1000))
    })
  })
  await connect(nostr)
  await office.resume()
  const now = Math.floor(Date.now() / 1000)
  nostr.subscribe({ id: 'office', tags: {}, since: ledger.data.readTo ? ledger.data.readTo - OVERLAP_S : now - FIRST_LOOKBACK_S })

  for (;;) {
    await sleep(forever ? 60_000 : 1000)
    await queue
    ledger.save()
    if (forever) await office.resume().catch((e) => log(`error: ${(e as Error).message}`))
    else if (Date.now() - last > 5000) break
  }
  nostr.disconnect(RELAY)
}

/** Post the office's public letters: who it is, and the blank form. */
async function publish(): Promise<void> {
  const { identity, ledger } = open()
  const nostr = new NostrService()
  await connect(nostr)
  for (const [name, build] of [['name tag', nameTag], ['blank form', blankForm]] as const) {
    if (ledger.data.published[name]) {
      log(`${name}: already posted (${ledger.data.published[name]})`)
      continue
    }
    const letter = await build(identity)
    const event = await identity.publicEvent({ envelopeHash: letter.envelopeHash, type: letter.type, bundle: letter.tar, createdAt: Math.floor(Date.now() / 1000) })
    if (await post(nostr, event)) {
      ledger.data.published[name] = letter.envelopeHash
      ledger.save()
      log(`${name}: posted, letter ${letter.envelopeHash}`)
    } else log(`${name}: not posted`)
  }
  nostr.disconnect(RELAY)
}

function status(): void {
  const { identity, ledger } = open()
  console.log(`${OFFICE_NAME}  0x${identity.address}`)
  console.log(`people ${ledger.people()} of ${MAX_PEOPLE} (at most ${MAX_PER_ADDRESS} an applicant), passports ${ledger.passports()}, requests ${ledger.entries.length}`)
  for (const e of ledger.entries) {
    const who = e.holder ? `${e.holder.given} ${e.holder.surname}, ${e.holder.realm}, born ${e.holder.born}, ${e.holder.sex}` : ''
    const sent = e.posted.form && (e.decision === 'declined' || e.posted.passport) ? '' : '  NOT YET SENT'
    console.log(`${e.reference}  ${e.decided}  0x${e.applicant.slice(0, 8)}…  ${e.decision.padEnd(8)}  ${e.number ?? ''}  ${who}${e.expires ? `, expires ${e.expires}` : ''}${e.renews ? `, renews ${e.renews}` : ''}${e.decision === 'declined' ? e.reasons.join(' ') : ''}${sent}`)
  }
}

async function main(): Promise<void> {
  const cmd = process.argv[2]
  if (cmd === 'init') {
    const { identity, created } = open()
    console.log(`${created ? 'made' : 'have'} the office's identity: 0x${identity.address}`)
    console.log(`key file: ${join(DIR, 'identity.key')}`)
  } else if (cmd === 'publish') await publish()
  else if (cmd === 'serve') await work(true)
  else if (cmd === 'once') await work(false)
  else if (cmd === 'status') status()
  else {
    console.error('usage: office.sh init | publish | serve | once | status')
    process.exit(2)
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(`error: ${(e as Error).message}`)
    process.exit(1)
  }
)
