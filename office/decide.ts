// The decision on one request: approve or decline, with every reason that applies. Pure: it reads
// the ledger and changes nothing.
import type { Entry, Ledger } from './ledger.js'
import { addDays, AGES, MAX_PEOPLE, MAX_PER_ADDRESS, REALMS, RENEW_WINDOW_DAYS } from './rules.js'

export type Decision =
  | { decision: 'approved'; kind: 'new'; realm: string; sex: 'M' | 'F'; age: string; expired: boolean }
  | { decision: 'approved'; kind: 'renewal'; of: Entry }
  | { decision: 'declined'; kind: 'new' | 'renewal' | 'unreadable'; reasons: string[] }

const list = (o: Record<string, unknown>): string => Object.keys(o).join(', ')

/**
 * `args` is the form as the applicant sent it; `applicant` their address (hex); `today` YYYY-MM-DD.
 */
export function decide(args: unknown, applicant: string, ledger: Ledger, today: string): Decision {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return { decision: 'declined', kind: 'unreadable', reasons: ['The form could not be read.'] }
  const a = args as Record<string, unknown>
  const reasons: string[] = []
  if (a.official !== undefined && a.official !== null) reasons.push('The section "For official use only" was not left blank.')

  if (a.kind === 'renewal') {
    const number = typeof a.renews === 'string' ? a.renews.trim().toUpperCase() : ''
    const of = number ? ledger.byNumber(number) : undefined
    // One answer for "no such passport" and "not yours": the office does not say which numbers exist.
    if (!of || of.applicant !== applicant) {
      reasons.push(number ? `The office has issued you no passport with the number ${number}.` : 'The form does not give the number of the passport to renew.')
      return { decision: 'declined', kind: 'renewal', reasons }
    }
    const next = ledger.renewalOf(number)
    if (next) reasons.push(`Passport ${number} has already been renewed. Its replacement is ${next.number}; that is the one to renew.`)
    else {
      const from = addDays(of.expires!, -RENEW_WINDOW_DAYS)
      if (today < from) reasons.push(`Passport ${number} is valid until ${of.expires}. It can be renewed from ${from}, ${RENEW_WINDOW_DAYS} days before it expires.`)
    }
    return reasons.length ? { decision: 'declined', kind: 'renewal', reasons } : { decision: 'approved', kind: 'renewal', of }
  }

  if (a.kind !== 'new') {
    reasons.push('The form does not say whether it asks for a new passport or a renewal.')
    return { decision: 'declined', kind: 'unreadable', reasons }
  }
  if (typeof a.realm !== 'string' || !REALMS[a.realm]) {
    reasons.push(a.realm === 'MOR' ? 'The office does not issue passports of Mordor.' : `The country must be one of: ${Object.values(REALMS).join(', ')}.`)
  }
  if (a.sex !== 'M' && a.sex !== 'F') reasons.push('The form must say male or female.')
  if (typeof a.age !== 'string' || !AGES[a.age]) reasons.push(`The age must be one of: ${list(AGES)}.`)
  if (a.expired !== undefined && typeof a.expired !== 'boolean') reasons.push('The form could not be read.')
  if (ledger.people(applicant) >= MAX_PER_ADDRESS) reasons.push(`You have already been issued ${MAX_PER_ADDRESS} people's passports, which is the most one applicant may hold. You can renew one of them when it is near its end.`)
  if (ledger.people() >= MAX_PEOPLE) reasons.push(`The office has issued all ${MAX_PEOPLE} of the passports it may issue for now.`)
  if (reasons.length) return { decision: 'declined', kind: 'new', reasons }
  return { decision: 'approved', kind: 'new', realm: a.realm as string, sex: a.sex as 'M' | 'F', age: a.age as string, expired: a.expired === true }
}
