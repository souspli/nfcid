/**
 * Issues a passport from one of the test authorities (authority.ts): a made-up person, signed by
 * that realm's document signer. Writes <data-dir>/passports/<realm>-<surname>-<given>.json in the
 * shape the NFC ID app exports, which package.ts and Souspli read.
 *
 *   npx tsx nfcid-local/issue.ts <data-dir> <trust-dir> <REALM> --surname S --given G --born YYYY-MM-DD --sex M|F|X
 *                                [--expires YYYY-MM-DD] [--number XX0000001] [--renew] [--file <name>]
 *   npx tsx nfcid-local/issue.ts <data-dir> <trust-dir> --cast
 *
 * Each passport has a chip key of its own (P-256), kept in <data-dir>/chips and listed in the
 * passport as DG15, so that tap.ts can sign a Souspli address as the chip of a real one does.
 *
 * A person who already has a passport keeps it: the file is left alone, so its nullifiers stay
 * the same. --renew issues another with a new document number, as a renewal would. --file names
 * the passport's file (without .json) in place of the name made from the person's; the passport
 * office uses it, with --number, so that asking twice for one passport makes it once.
 */
import { generateKeyPairSync } from "crypto"
import fs from "fs"
import path from "path"
import { loadKeypairFromFile } from "@zkpassport/utils/passport-generator"
import { readCertificate, realmFiles } from "./authority"
import { CAST, mrz, REALMS, type Person } from "./realms"
import { syntheticExport } from "./sod"

const [dataDir, trustDir, ...rest] = process.argv.slice(2)

/** The next document number of a realm: its first two letters and a count kept in the data folder. */
function nextNumber(realm: string): string {
  const file = path.join(dataDir, "serials.json")
  const serials: Record<string, number> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {}
  serials[realm] = (serials[realm] ?? 0) + 1
  fs.writeFileSync(file, JSON.stringify(serials, null, 2) + "\n")
  return realm.slice(0, 2) + String(serials[realm]).padStart(7, "0")
}

const slug = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

async function issue(p: Omit<Person, "number" | "expires"> & { expires?: string; number?: string; file?: string }, renew: boolean) {
  if (!REALMS[p.realm]) throw new Error(`no such realm: ${p.realm} (have ${Object.keys(REALMS).join(", ")})`)
  const f = realmFiles(dataDir, trustDir, p.realm)
  if (!fs.existsSync(f.dscKey) || !fs.existsSync(f.dscPem)) throw new Error(`${p.realm} has no keys in ${dataDir}/keys; run zk/authority.sh init`)
  const dir = path.join(dataDir, "passports")
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (p.file !== undefined && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(p.file)) throw new Error("--file is a name of lower-case letters, digits and hyphens")
  const base = p.file ?? `${p.realm.toLowerCase()}-${slug(p.surname)}-${slug(p.given)}`
  const first = path.join(dir, `${base}.json`)
  if (fs.existsSync(first) && !renew) {
    console.log(`kept    ${first}`)
    return
  }
  const tenYears = new Date()
  tenYears.setUTCFullYear(tenYears.getUTCFullYear() + 10)
  const { file: _file, ...who } = p
  const person: Person = { ...who, expires: p.expires ?? tenYears.toISOString().slice(0, 10), number: p.number ?? nextNumber(p.realm) }
  const zone = mrz(person) // checks everything before any key is read
  const out = fs.existsSync(first) ? path.join(dir, `${base}-${person.number.toLowerCase()}.json`) : first
  if (fs.existsSync(out)) throw new Error(`${out} is already there`)
  const chip = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  const exp = await syntheticExport(zone, readCertificate(f.dscPem), await loadKeypairFromFile(f.dscKey), chip.publicKey.export({ type: "spki", format: "der" }))
  fs.mkdirSync(path.join(dataDir, "chips"), { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(dataDir, "chips", path.basename(out, ".json") + ".pem"), chip.privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 })
  fs.writeFileSync(out, JSON.stringify(exp, null, 2) + "\n", { mode: 0o600 })
  console.log(`issued  ${out}  (${REALMS[p.realm].name}, ${person.number}, born ${person.born}, expires ${person.expires})`)
}

async function main() {
  if (!dataDir || !trustDir || rest.length === 0) {
    console.error("usage: issue.ts <data-dir> <trust-dir> <REALM> --surname S --given G --born YYYY-MM-DD --sex M|F|X [--expires YYYY-MM-DD] [--number N] [--renew]\n       issue.ts <data-dir> <trust-dir> --cast")
    process.exit(2)
  }
  if (rest[0] === "--cast") {
    for (const p of CAST) await issue(p, false)
    return
  }
  const realm = rest[0].toUpperCase()
  const opt: Record<string, string> = {}
  let renew = false
  for (let i = 1; i < rest.length; i++) {
    const k = rest[i]
    if (k === "--renew") renew = true
    else if (["--surname", "--given", "--born", "--sex", "--expires", "--number", "--file"].includes(k) && i + 1 < rest.length) opt[k.slice(2)] = rest[++i]
    else throw new Error(`unknown option: ${k}`)
  }
  for (const k of ["surname", "given", "born", "sex"]) if (!opt[k]) throw new Error(`--${k} is needed`)
  await issue({ realm, surname: opt.surname, given: opt.given, born: opt.born, sex: opt.sex.toUpperCase() as Person["sex"], expires: opt.expires, number: opt.number?.toUpperCase(), file: opt.file }, renew)
}

main().catch((e) => {
  console.error(`error: ${String(e?.message ?? e).split("\n")[0].slice(0, 300)}`)
  process.exit(1)
})
