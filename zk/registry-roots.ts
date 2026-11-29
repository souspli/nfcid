/**
 * Prints the certificate-registry root of every state under a trust directory: what a verifier
 * pins to accept proofs from that state's passports. Run through `zk/registry-roots.sh`.
 */
import fs from "fs"
import path from "path"
import { registryOf } from "./common"

async function main() {
  const trust = process.argv[2]
  const roots: { state: string; certificates: number; root: string }[] = []
  for (const state of fs.readdirSync(trust).sort()) {
    const dir = path.join(trust, state)
    if (!fs.statSync(dir).isDirectory()) continue
    const r = await registryOf(dir)
    roots.push({ state, certificates: r.certificates.length, root: "0x" + BigInt(r.root).toString(16).padStart(64, "0") })
  }
  console.log(JSON.stringify(roots, null, 2))
}

main().catch((e) => {
  console.error(`error: ${String(e?.message ?? e).split("\n")[0].slice(0, 200)}`)
  process.exit(1)
})
