// The office at work: one sealed letter in, a decision recorded, a passport issued, the answers
// posted. Every step is recorded before the next begins and can be done again without harm, so a
// stop at any point loses no request and issues no passport twice.
import { decide } from './decide.js'
import type { Identity } from './identity.js'
import type { Entry, Ledger } from './ledger.js'
import { approvalNotes, formCopy, passportLetter, type Reading } from './letters.js'
import { makeHolder, pastExpiry, systemRng, type Rng } from './people.js'
import { addDays, VALID_DAYS } from './rules.js'
import { admitBundle, buildSealedEvent, cborToJs, hash, MAX_INLINE_BUNDLE, NOSTR_ENC_SCHEME, parseBundle, requestProgram, SEALED_TYPE, toHex, type NostrEvent, type ParsedThingEvent } from './souspli.js'

export interface Deps {
  identity: Identity
  ledger: Ledger
  /** Make the passport an approved entry describes, signed for the applicant's address, and
   *  return the reading. Asked twice for one entry, it makes the passport once. */
  issue(entry: Entry): Promise<Reading>
  /** Hand an event to the relay; true when a relay accepted it. */
  post(event: NostrEvent): Promise<boolean>
  /** YYYY-MM-DD */
  today(): string
  log(line: string): void
  rng?: Rng
}

/** The applicant's answers as the ledger keeps them: the form's own fields, bounded. */
function asked(args: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!args || typeof args !== 'object' || Array.isArray(args)) return out
  const a = args as Record<string, unknown>
  for (const k of ['kind', 'realm', 'sex', 'age', 'renews']) if (typeof a[k] === 'string') out[k] = (a[k] as string).slice(0, 40)
  if (typeof a.expired === 'boolean') out.expired = a.expired
  return out
}

export class Office {
  readonly #form = toHex(hash(requestProgram()))
  constructor(readonly d: Deps) {}

  /** Read one relay event. Returns what became of it, for the log. */
  async handle(ev: ParsedThingEvent): Promise<string> {
    if (ev.type !== SEALED_TYPE) return 'ignored: not sealed'
    if (!ev.bundle || ev.bundle.length > MAX_INLINE_BUNDLE) return 'ignored: not an inline letter'
    if (toHex(hash(ev.bundle)) !== ev.envelopeHash) return 'ignored: bytes do not match their hash'
    let r
    try {
      r = admitBundle(parseBundle(ev.bundle), { unsealer: this.d.identity.unsealer })
    } catch (e) {
      return `ignored: unreadable (${(e as Error).message})`
    }
    if (r.status === 'not-for-me') return 'not for the office'
    if (r.status !== 'valid') return `ignored: ${r.status}`
    // A public letter admits without the office's key; anyone could post one dressed as sealed.
    if (!r.sealed) return 'ignored: not sealed'
    const applicant = toHex(r.envelope.author.k)
    if (applicant === this.d.identity.address) return 'seen: the office’s own letter'
    if (toHex(r.manifest.prog) !== this.#form) return `ignored: a ${r.manifest.type} letter, not the request form`

    const request = toHex(r.envelopeHash)
    let entry = this.d.ledger.byRequest(request)
    if (!entry) {
      const key = r.envelope.author.e === NOSTR_ENC_SCHEME && r.envelope.author.ek?.length === 32 ? toHex(r.envelope.author.ek) : null
      if (!key) return `ignored: request ${request.slice(0, 8)} names no key to answer to`
      entry = this.#decide(request, applicant, key, cborToJs(r.manifest.args))
      this.d.ledger.entries.push(entry)
      this.d.ledger.save()
      this.d.log(`${entry.reference}  ${entry.decision}  0x${applicant.slice(0, 8)}…  ${entry.kind}${entry.number ? `  ${entry.number}` : ''}${entry.decision === 'declined' ? `  (${entry.reasons.join(' ')})` : ''}`)
    }
    const owed = !(entry.posted.form && (entry.decision === 'declined' || entry.posted.passport))
    await this.complete(entry)
    return owed ? `${entry.reference}  answered` : `seen: ${entry.reference}`
  }

  #decide(request: string, applicant: string, applicantKey: string, args: unknown): Entry {
    const { ledger } = this.d
    const today = this.d.today()
    const rng = this.d.rng ?? systemRng
    const d = decide(args, applicant, ledger, today)
    const entry: Entry = { reference: ledger.nextReference(), request, applicant, applicantKey, decided: today, kind: d.kind, asked: asked(args), decision: d.decision, reasons: [], posted: {} }
    if (d.decision === 'declined') return { ...entry, reasons: d.reasons }
    if (d.kind === 'new') {
      entry.holder = makeHolder(d.realm, d.sex, d.age, ledger, today, rng)
      entry.expires = d.expired ? pastExpiry(today, rng) : addDays(today, VALID_DAYS)
    } else {
      entry.holder = d.of.holder
      entry.renews = d.of.number
      entry.expires = addDays(today, VALID_DAYS)
    }
    entry.number = ledger.nextNumber(entry.holder!.realm)
    entry.reasons = approvalNotes(entry, today)
    return entry
  }

  /** Do whatever is still owed on an entry: issue the passport, post the answers. */
  async complete(entry: Entry): Promise<void> {
    const { ledger, identity } = this.d
    const approved = entry.decision === 'approved'
    if (entry.posted.form && (!approved || entry.posted.passport)) return
    let reading: Reading | undefined
    if (approved) {
      reading = await this.d.issue(entry)
      if (!entry.issued) {
        entry.issued = true
        ledger.save()
      }
    }
    const send = async (which: 'form' | 'passport', tar: Uint8Array): Promise<void> => {
      if (tar.length > MAX_INLINE_BUNDLE) throw new Error(`${entry.reference}: the ${which} letter is ${tar.length} bytes, too large to send through a relay`)
      const event = await buildSealedEvent(tar, Math.floor(Date.now() / 1000))
      if (await this.d.post(event)) {
        entry.posted[which] = event.id
        ledger.save()
      } else this.d.log(`${entry.reference}  the relay did not take the ${which} letter; it will be sent again`)
    }
    if (!entry.posted.form) await send('form', await formCopy(identity, entry, reading))
    if (approved && !entry.posted.passport) await send('passport', await passportLetter(identity, entry, reading!))
  }

  /** Finish what an earlier run left unfinished. */
  async resume(): Promise<void> {
    for (const entry of this.d.ledger.entries) {
      try {
        await this.complete(entry)
      } catch (e) {
        this.d.log(`${entry.reference}  ${(e as Error).message}`)
      }
    }
  }
}
