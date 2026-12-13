// Makes up the person a passport is for. The applicant chooses country, sex and an age range;
// the name and the date of birth are the office's.
import { randomInt } from 'node:crypto'
import type { Holder, Ledger } from './ledger.js'
import { addDays, AGES, isoDate } from './rules.js'

const NAMES: Record<string, { M: string[]; F: string[]; surnames: string[] }> = {
  GON: {
    M: ['Beregond', 'Bergil', 'Damrod', 'Mablung', 'Hirgon', 'Ingold', 'Forlong', 'Duinhir', 'Golasgil', 'Derufin', 'Angbor', 'Hirluin', 'Targon', 'Iorlas', 'Cirion', 'Hallas', 'Baranor', 'Anborn', 'Dervorin', 'Ecthelion'],
    F: ['Ioreth', 'Finduilas', 'Morwen', 'Ivriniel', 'Lothiriel', 'Gilraen', 'Firiel', 'Berethiel', 'Almiel', 'Rian', 'Vanimelde', 'Telperien', 'Mirien', 'Idril', 'Nimloth', 'Aerin', 'Lalaith', 'Meleth', 'Silmarien', 'Ancalime'],
    surnames: ['Lossarnach', 'Anfalas', 'Lebennin', 'Pelargir', 'Ringlo', 'Lamedon', 'Morthond', 'Linhir', 'Ethring', 'Calembel', 'Erech', 'Tarlang', 'Belfalas', 'Pinnath', 'Anorien', 'Osgiliath', 'Emyn Arnen', 'Cair Andros', 'Tolfalas', 'Harlond']
  },
  ROH: {
    M: ['Gamling', 'Erkenbrand', 'Grimbold', 'Elfhelm', 'Hama', 'Ceorl', 'Dunhere', 'Deorwine', 'Guthlaf', 'Widfara', 'Herefara', 'Herubrand', 'Horn', 'Fastred', 'Harding', 'Eothain', 'Baldor', 'Folcred', 'Gleowine', 'Leofa'],
    F: ['Hild', 'Elfhild', 'Theodwyn', 'Aldburg', 'Wulfrun', 'Eadgyth', 'Leofwyn', 'Hereswith', 'Mildreth', 'Cwen', 'Saelith', 'Frithuswith', 'Ethelwyn', 'Godgifu', 'Winfrith', 'Sunngifu', 'Beorhtwyn', 'Elfgifu', 'Osthryth', 'Edelwyn'],
    surnames: ['Westfold', 'Eastfold', 'Aldburg', 'Harrowdale', 'Entwade', 'Snowbourn', 'Wold', 'Fenmarch', 'Dunharrow', 'Hornburg', 'Underharrow', 'Upbourn', 'Grimslade', 'Folde', 'Westemnet', 'Eastemnet', 'Isenford', 'Mering', 'Deeping', 'Helmsgate']
  },
  SHR: {
    M: ['Bodo', 'Drogo', 'Fosco', 'Largo', 'Milo', 'Otho', 'Polo', 'Rudigar', 'Sancho', 'Wilcome', 'Andwise', 'Halfred', 'Hamson', 'Tolman', 'Holman', 'Erling', 'Hending', 'Carl', 'Robin', 'Folco'],
    F: ['Daisy', 'Marigold', 'Primula', 'Pansy', 'Poppy', 'Peony', 'Myrtle', 'Mentha', 'Melilot', 'Lily', 'Laura', 'Angelica', 'Belba', 'Camellia', 'Celandine', 'Donnamira', 'Estella', 'Hilda', 'Linda', 'Rosa'],
    surnames: ['Boffin', 'Bolger', 'Bracegirdle', 'Brockhouse', 'Burrows', 'Chubb', 'Cotton', 'Goodbody', 'Grubb', 'Hornblower', 'Proudfoot', 'Sandyman', 'Smallburrow', 'Twofoot', 'Whitfoot', 'Noakes', 'Rumble', 'Headstrong', 'Greenhand', 'Brownlock']
  },
  RIV: {
    M: ['Lindir', 'Erestor', 'Gildor', 'Galdor', 'Elladan', 'Elrohir', 'Gelmir', 'Aegnor', 'Edrahil', 'Mablung', 'Beleg', 'Daeron', 'Saeros', 'Voronwe', 'Annael', 'Arminas', 'Ereinion', 'Rumil', 'Orophin', 'Haldir'],
    F: ['Nellas', 'Aredhel', 'Elwing', 'Nimrodel', 'Mithrellas', 'Earwen', 'Anaire', 'Elenwe', 'Indis', 'Miriel', 'Nerdanel', 'Amarie', 'Finduilas', 'Celebrian', 'Luthien', 'Melian', 'Ithilwen', 'Lalwen', 'Irime', 'Findis'],
    surnames: ['Imladris', 'Bruinen', 'Mitheithel', 'Eregion', 'Lindon', 'Forlond', 'Harlond', 'Mithlond', 'Ossiriand', 'Nevrast', 'Falas', 'Hithlum', 'Doriath', 'Gondolin', 'Nargothrond', 'Sirion', 'Eglarest', 'Brithombar', 'Balar', 'Lorien']
  },
  ERB: {
    M: ['Balin', 'Dwalin', 'Fili', 'Kili', 'Dori', 'Nori', 'Ori', 'Oin', 'Bifur', 'Bofur', 'Bombur', 'Fundin', 'Groin', 'Farin', 'Borin', 'Nain', 'Dain', 'Thror', 'Frerin', 'Narvi'],
    F: ['Dis', 'Hlin', 'Signy', 'Gerd', 'Frida', 'Solveig', 'Ragna', 'Dagny', 'Sigrun', 'Yrsa', 'Hervor', 'Gudrun', 'Brynja', 'Eir', 'Idun', 'Asta', 'Thora', 'Runa', 'Vigdis', 'Alfhild'],
    surnames: ['Ironfoot', 'Stonehelm', 'Oakenshield', 'Longbeard', 'Firebeard', 'Broadbeam', 'Stiffbeard', 'Blacklock', 'Stonefoot', 'Ironfist', 'Deepdelver', 'Goldhand', 'Anvilbreaker', 'Hammerfell', 'Ravenhill', 'Dalewarden', 'Greyhame', 'Coalbiter', 'Runecarver', 'Mithrilvein']
  }
}

export interface Rng {
  /** A whole number from 0 to n - 1. */
  below(n: number): number
}
export const systemRng: Rng = { below: (n) => randomInt(n) }

/** A name nobody has been issued. 400 per country and sex; the office stops at 500 people in all. */
function freeName(realm: string, sex: 'M' | 'F', ledger: Ledger, rng: Rng): { surname: string; given: string } {
  const pool = NAMES[realm]
  if (!pool) throw new Error(`no names for ${realm}`)
  const free: { surname: string; given: string }[] = []
  for (const surname of pool.surnames) for (const given of pool[sex]) if (!ledger.nameTaken(surname, given)) free.push({ surname, given })
  if (free.length === 0) throw new Error(`every ${realm} name has been used`)
  return free[rng.below(free.length)]
}

/** A birth date that makes the person between `lo` and `hi` whole years old today. */
function birthDate(lo: number, hi: number, today: string, rng: Rng): string {
  const t = new Date(today + 'T00:00:00Z')
  // Youngest: turned `lo` today. Oldest: turns `hi + 1` tomorrow.
  const latest = isoDate(new Date(Date.UTC(t.getUTCFullYear() - lo, t.getUTCMonth(), t.getUTCDate())))
  const earliest = addDays(isoDate(new Date(Date.UTC(t.getUTCFullYear() - hi - 1, t.getUTCMonth(), t.getUTCDate()))), 1)
  const days = Math.round((Date.parse(latest) - Date.parse(earliest)) / 86_400_000)
  return addDays(earliest, rng.below(days + 1))
}

export function makeHolder(realm: string, sex: 'M' | 'F', age: string, ledger: Ledger, today: string, rng: Rng = systemRng): Holder {
  const range = AGES[age]
  if (!range) throw new Error(`no such age range: ${age}`)
  return { realm, sex, ...freeName(realm, sex, ledger, rng), born: birthDate(range[0], range[1], today, rng) }
}

/** The expiry of a passport asked for already expired: between one month and one year ago. */
export const pastExpiry = (today: string, rng: Rng = systemRng): string => addDays(today, -(30 + rng.below(336)))
