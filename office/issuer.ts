// Issues a passport with this repository's own tools: zk/issue.sh makes it under the realm's
// document signer, zk/tap.sh has its chip sign the applicant's address.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { Entry } from './ledger.js'
import type { Reading } from './letters.js'

const run = promisify(execFile)
const ZK = fileURLToPath(new URL('../zk/', import.meta.url))

/** `dataDir` is the authority's folder (MIDDLE_EARTH_DIR): keys, passports, readings. */
export function issuer(dataDir: string): (entry: Entry) => Promise<Reading> {
  const env = { ...process.env, MIDDLE_EARTH_DIR: dataDir }
  return async (entry) => {
    const h = entry.holder!
    const name = `office-${entry.number!.toLowerCase()}`
    const reading = join(dataDir, 'readings', `${name}-${entry.applicant.slice(0, 8)}.json`)
    if (!existsSync(reading)) {
      const opts = { env, maxBuffer: 1 << 20 }
      // Leaves the passport alone if this number was already issued.
      await run(join(ZK, 'issue.sh'), [h.realm, '--surname', h.surname, '--given', h.given, '--born', h.born, '--sex', h.sex, '--expires', entry.expires!, '--number', entry.number!, '--file', name], opts)
      await run(join(ZK, 'tap.sh'), [name, `0x${entry.applicant}`], opts)
    }
    return JSON.parse(readFileSync(reading, 'utf8')) as Reading
  }
}
