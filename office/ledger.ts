// The office's record: every request it has decided, and every passport it has issued. One JSON
// file, rewritten whole and atomically on each change. Both caps are counted from it.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface Holder {
  realm: string
  surname: string
  given: string
  /** YYYY-MM-DD */
  born: string
  sex: 'M' | 'F'
}

export interface Entry {
  /** The office's reference: ME-000001, in order of decision. */
  reference: string
  /** Envelope hash of the request letter, hex. */
  request: string
  /** The applicant's address, 40 hex. */
  applicant: string
  /** The applicant's encryption key (32 bytes hex): what the answers are sealed to. */
  applicantKey: string
  /** YYYY-MM-DD the request was decided. */
  decided: string
  kind: 'new' | 'renewal' | 'unreadable'
  /** What the form asked for, as sent. */
  asked: Record<string, unknown>
  decision: 'approved' | 'declined'
  reasons: string[]
  // ── approved only ──
  holder?: Holder
  number?: string
  /** YYYY-MM-DD */
  expires?: string
  /** For a renewal: the number of the passport this one replaces. */
  renews?: string
  /** Set once the passport file exists. */
  issued?: boolean
  /** Relay event ids of the answers, set when a relay has accepted each. */
  posted: { form?: string; passport?: string }
}

interface Data {
  version: 1
  entries: Entry[]
  /** Newest relay event time read, unix seconds: where the next read starts. */
  readTo: number
  /** Envelope hashes of the office's public letters, once posted. */
  published: Record<string, string>
}

export class Ledger {
  data: Data
  constructor(readonly file: string) {
    this.data = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Data) : { version: 1, entries: [], readTo: 0, published: {} }
    if (this.data.version !== 1) throw new Error(`${file}: a ledger this version cannot read`)
  }

  save(): void {
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data, null, 2) + '\n', { mode: 0o600 })
    renameSync(tmp, this.file)
  }

  get entries(): Entry[] {
    return this.data.entries
  }
  byRequest(hash: string): Entry | undefined {
    return this.entries.find((e) => e.request === hash)
  }
  byNumber(number: string): Entry | undefined {
    return this.entries.find((e) => e.decision === 'approved' && e.number === number)
  }
  /** The passport that replaced this one, if it has been renewed. */
  renewalOf(number: string): Entry | undefined {
    return this.entries.find((e) => e.decision === 'approved' && e.renews === number)
  }
  /** People made: approved new passports. Renewals are the same people. */
  people(applicant?: string): number {
    return this.entries.filter((e) => e.decision === 'approved' && e.kind === 'new' && (applicant === undefined || e.applicant === applicant)).length
  }
  passports(): number {
    return this.entries.filter((e) => e.decision === 'approved').length
  }
  nextReference(): string {
    return `ME-${String(this.entries.length + 1).padStart(6, '0')}`
  }
  /** The next document number of a realm: two letters, a 1 (the command-line tools' numbers have
   *  a 0 there), and a count. */
  nextNumber(realm: string): string {
    const n = this.entries.filter((e) => e.decision === 'approved' && e.holder?.realm === realm).length + 1
    return `${realm.slice(0, 2)}1${String(n).padStart(6, '0')}`
  }
  nameTaken(surname: string, given: string): boolean {
    return this.entries.some((e) => e.holder?.surname === surname && e.holder.given === given)
  }
}
