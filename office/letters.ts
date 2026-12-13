// The letters the office writes: the returned copy of a request form, the Passport letter that
// follows an approval, and its two public letters (a name tag and a blank form).
import type { Identity } from './identity.js'
import type { Entry } from './ledger.js'
import { addDays, RENEW_WINDOW_DAYS, VALID_DAYS } from './rules.js'
import { admitBundle, buildBundle, buildSealedBundle, jsToCbor, nametagProgram, NOSTR_ENC_SCHEME, parseBundle, passportProgram, REQUEST_TYPE, requestProgram, toHex } from './souspli.js'

export const OFFICE_NAME = 'Middle-earth Passport Office'

const enc = (id: Identity) => ({ e: NOSTR_ENC_SCHEME, ek: id.encKey })
const now = (): number => Math.floor(Date.now() / 1000)

/** The applicant's own answers, and nothing else they may have put in the form. */
function answers(asked: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of ['kind', 'realm', 'sex', 'age', 'renews']) if (typeof asked[k] === 'string') out[k] = (asked[k] as string).slice(0, 40)
  if (asked.expired === true) out.expired = true
  return out
}

/** A reading file (the reader app's export format) as the files a letter or a file needs. */
export interface Reading {
  files: { DG1: string; 'EF.SOD': string; DG15?: string }
  [k: string]: unknown
}

/** The form, returned: the applicant's answers and the official section. Sealed to the applicant
 *  and to the office. `reading` is given for an approval. */
export async function formCopy(id: Identity, entry: Entry, reading?: Reading): Promise<Uint8Array> {
  const official: Record<string, unknown> = { decision: entry.decision, reference: entry.reference, decided: entry.decided, reasons: entry.reasons }
  if (entry.decision === 'approved') {
    official.holder = { ...entry.holder, number: entry.number, expires: entry.expires }
    if (reading) official.reading = JSON.stringify(reading)
  }
  return buildSealedBundle(id.signer, [Buffer.from(entry.applicantKey, 'hex'), id.encKey], {
    program: requestProgram(),
    type: REQUEST_TYPE,
    args: jsToCbor({ ...answers(entry.asked), official }),
    created: now(),
    enc: enc(id)
  })
}

/** What an approval tells the applicant beside the passport's details. */
export function approvalNotes(entry: Entry, today: string): string[] {
  const notes: string[] = []
  if (entry.renews) notes.push(`This passport replaces ${entry.renews}. It is for the same person and has a new number.`)
  if (entry.expires! < today) notes.push(`As asked, this passport had already expired when it was issued (on ${entry.expires}).`)
  else notes.push(`Valid for ${VALID_DAYS} days, until ${entry.expires}. It can be renewed from ${addDays(entry.expires!, -RENEW_WINDOW_DAYS)}.`)
  notes.push('The passport follows as a separate Passport letter.')
  return notes
}

/** The passport, as a letter of Souspli's built-in Passport type, sealed to the applicant and
 *  to the office. It carries no chip signature: a chip signs the key of a letter's author, and
 *  the author here is the office. The signed reading for the applicant is on their form. */
export async function passportLetter(id: Identity, entry: Entry, reading: Reading): Promise<Uint8Array> {
  const args: Record<string, string> = { dg1: reading.files.DG1, sod: reading.files['EF.SOD'] }
  if (reading.files.DG15) args.dg15 = reading.files.DG15
  return buildSealedBundle(id.signer, [Buffer.from(entry.applicantKey, 'hex'), id.encKey], {
    program: passportProgram(),
    type: 'passport',
    args: jsToCbor(args),
    created: now(),
    enc: enc(id)
  })
}

export interface PublicLetter {
  tar: Uint8Array
  envelopeHash: string
  type: string
}

async function publicLetter(id: Identity, type: string, program: Uint8Array, args: Record<string, unknown>): Promise<PublicLetter> {
  const tar = await buildBundle(id.signer, { program, type, args: jsToCbor(args), created: now(), enc: enc(id) })
  const r = admitBundle(parseBundle(tar))
  if (r.status !== 'valid') throw new Error(`the office's own ${type} letter does not admit: ${r.status}`)
  return { tar, envelopeHash: toHex(r.envelopeHash), type }
}

/** Who the office is, and the form with nothing filled in: holding it is what lets someone
 *  start a request (Souspli offers every type in your library under New). */
export const nameTag = (id: Identity): Promise<PublicLetter> => publicLetter(id, 'nametag', nametagProgram(), { name: OFFICE_NAME })
export const blankForm = (id: Identity): Promise<PublicLetter> => publicLetter(id, REQUEST_TYPE, requestProgram(), {})
