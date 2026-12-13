// The office's rules, in one place.

/** People the office will ever make. A renewal is the same person and does not count. */
export const MAX_PEOPLE = 500
/** People one Souspli address may be issued. */
export const MAX_PER_ADDRESS = 3
/** A passport is valid this many days from the day it is issued. */
export const VALID_DAYS = 60
/** A passport can be renewed from this many days before it expires. */
export const RENEW_WINDOW_DAYS = 14

/** The countries an applicant may choose. Mordor is a realm of the authority, not of the office. */
export const REALMS: Record<string, string> = { GON: 'Gondor', ROH: 'Rohan', SHR: 'The Shire', RIV: 'Rivendell', ERB: 'Erebor' }

/** Age ranges: youngest and oldest age in whole years, on the day of issue. A passport writes a
 *  birth year as two digits, so nobody is made older than 89. */
export const AGES: Record<string, [number, number]> = {
  'under-18': [10, 17],
  '18-29': [18, 29],
  '30-49': [30, 49],
  '50-69': [50, 69],
  '70-plus': [70, 89]
}

export const DAY_MS = 86_400_000
/** YYYY-MM-DD in UTC. */
export const isoDate = (d: Date): string => d.toISOString().slice(0, 10)
export const addDays = (date: string, days: number): string => isoDate(new Date(Date.parse(date + 'T00:00:00Z') + days * DAY_MS))
