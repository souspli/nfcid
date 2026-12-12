/**
 * The made-up states the test authorities issue passports for, and the machine-readable zone of a
 * passport. None of the codes is an ISO 3166 code, so a rule that names them can never be met by
 * a real passport.
 */
export const REALMS: Record<string, { name: string; authority: string }> = {
  GON: { name: "Gondor", authority: "Citadel of Minas Tirith" },
  ROH: { name: "Rohan", authority: "Golden Hall of Edoras" },
  SHR: { name: "The Shire", authority: "Mayor of Michel Delving" },
  RIV: { name: "Rivendell", authority: "House of Elrond" },
  ERB: { name: "Erebor", authority: "King under the Mountain" },
  MOR: { name: "Mordor", authority: "Barad-dur Registry" },
}

export interface Person {
  realm: string
  surname: string
  given: string
  /** YYYY-MM-DD */
  born: string
  sex: "M" | "F" | "X"
  /** YYYY-MM-DD */
  expires: string
  /** Nine characters, A-Z and 0-9. */
  number: string
}

/** ICAO 9303 check digit: weights 7, 3, 1; digits as they are, A-Z as 10 to 35, the filler as 0. */
export function checkDigit(s: string): string {
  let sum = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    const v = c === "<" ? 0 : c >= "0" && c <= "9" ? c.charCodeAt(0) - 48 : c >= "A" && c <= "Z" ? c.charCodeAt(0) - 55 : -1
    if (v < 0) throw new Error(`"${c}" cannot be in a machine-readable zone`)
    sum += v * [7, 3, 1][i % 3]
  }
  return String(sum % 10)
}

/** A name as the zone writes it: capitals without accents, anything else a filler. */
function zoneName(s: string): string {
  const out = s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]+/g, "<")
    .replace(/^<+|<+$/g, "")
  if (!out) throw new Error(`"${s}" has no letters`)
  return out
}

function yymmdd(date: string, what: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m || Number.isNaN(Date.parse(date + "T00:00:00Z"))) throw new Error(`${what} must be a date like 1990-09-22`)
  return m[1].slice(2) + m[2] + m[3]
}

/** The two 44-character lines of a passport (TD3), joined. */
export function mrz(p: Person): string {
  if (!REALMS[p.realm]) throw new Error(`no such realm: ${p.realm} (have ${Object.keys(REALMS).join(", ")})`)
  if (!/^[A-Z0-9]{9}$/.test(p.number)) throw new Error("a document number is nine characters, A-Z and 0-9")
  if (!["M", "F", "X"].includes(p.sex)) throw new Error("sex is M, F or X")
  const names = `${zoneName(p.surname)}<<${zoneName(p.given)}`
  if (names.length > 39) throw new Error("the name is too long for the zone (39 characters)")
  const line1 = `P<${p.realm}${names.padEnd(39, "<")}`
  const born = yymmdd(p.born, "the birth date")
  const expires = yymmdd(p.expires, "the expiry date")
  const personal = "<".repeat(14)
  const number = p.number + checkDigit(p.number)
  const birth = born + checkDigit(born)
  const expiry = expires + checkDigit(expires)
  const optional = personal + checkDigit(personal)
  const line2 = `${number}${p.realm}${birth}${p.sex === "X" ? "<" : p.sex}${expiry}${optional}`
  const out = line1 + line2 + checkDigit(number + birth + expiry + optional)
  if (out.length !== 88) throw new Error("the zone came out the wrong length")
  return out
}

/** The people `issue.sh --cast` makes: enough to test who gets in and who does not. */
export const CAST: (Omit<Person, "number" | "expires"> & { expires?: string })[] = [
  { realm: "SHR", surname: "Baggins", given: "Frodo", born: "1990-09-22", sex: "M" },
  { realm: "SHR", surname: "Gamgee", given: "Samwise", born: "1992-04-06", sex: "M" },
  { realm: "SHR", surname: "Took", given: "Peregrin", born: "1999-05-01", sex: "M" },
  { realm: "GON", surname: "Elessar", given: "Aragorn", born: "1975-03-01", sex: "M" },
  { realm: "GON", surname: "Hurin", given: "Faramir", born: "1983-07-14", sex: "M" },
  { realm: "ROH", surname: "Eorling", given: "Eowyn", born: "1995-11-02", sex: "F" },
  { realm: "ROH", surname: "Eorling", given: "Eomer", born: "1991-06-19", sex: "M" },
  { realm: "RIV", surname: "Undomiel", given: "Arwen", born: "1971-02-10", sex: "F" },
  { realm: "ERB", surname: "Gloinul", given: "Gimli", born: "1979-08-30", sex: "M" },
  // The ones a rule should turn away: too young, expired, and from a realm the rule leaves out.
  { realm: "SHR", surname: "Gamgee", given: "Elanor", born: "2015-03-25", sex: "F" },
  { realm: "SHR", surname: "Baggins", given: "Bilbo", born: "1960-09-22", sex: "M", expires: "2020-09-22" },
  { realm: "MOR", surname: "Morgul", given: "Gothmog", born: "1970-01-13", sex: "M" },
]
