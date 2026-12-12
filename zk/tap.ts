/**
 * "Taps" a test passport (issue.ts) for a Souspli address: the passport's chip key signs the
 * challenge the NFC ID app derives from that address, and the result is written in the app's
 * export format with the signature in it, as a bound read of a real passport is.
 *
 *   npx tsx nfcid-local/tap.ts <data-dir> <passport.json | name> <0x address>
 *
 * Writes <data-dir>/readings/<name>-<first 8 hex of the address>.json. The signature is plain
 * ECDSA (r ‖ s) with SHA-256 over
 *   challenge = SHA-256("souspli-passport-bind-v1:" ‖ 20 address bytes)[0..8]
 * the same challenge as KeyBinding.kt in the app.
 */
import { createHash, createPrivateKey, sign } from "crypto"
import fs from "fs"
import path from "path"

const [dataDir, which, addressText] = process.argv.slice(2)

function main() {
  if (!dataDir || !which || !addressText) {
    console.error("usage: tap.ts <data-dir> <passport.json | name> <0x address>")
    process.exit(2)
  }
  if (!/^(0x)?[0-9a-fA-F]{40}$/.test(addressText)) throw new Error("a Souspli address is 0x and 40 hex characters")
  const address = Buffer.from(addressText.replace(/^0x/, ""), "hex")
  const name = path.basename(which, ".json")
  const passportFile = path.join(dataDir, "passports", `${name}.json`)
  const chipFile = path.join(dataDir, "chips", `${name}.pem`)
  if (!fs.existsSync(passportFile)) throw new Error(`no such passport: ${passportFile}`)
  if (!fs.existsSync(chipFile)) throw new Error(`${name} has no chip key in ${dataDir}/chips (issued before chips were added? issue it again)`)
  const passport = JSON.parse(fs.readFileSync(passportFile, "utf8"))
  if (!passport.files?.DG15) throw new Error(`${name} has no DG15`)

  const challenge = createHash("sha256").update("souspli-passport-bind-v1:", "ascii").update(address).digest().subarray(0, 8)
  const response = sign("sha256", challenge, { key: createPrivateKey(fs.readFileSync(chipFile, "utf8")), dsaEncoding: "ieee-p1363" })
  const reading = {
    schemaVersion: 1,
    synthetic: true,
    readAt: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    files: passport.files,
    chipAuth: {
      method: "Active Authentication",
      status: "Passed",
      detail: "simulated chip (P-256, SHA-256)",
      aaChallengeHex: challenge.toString("hex"),
      aaResponseHex: response.toString("hex"),
      aaBoundAddressHex: address.toString("hex"),
    },
  }
  const dir = path.join(dataDir, "readings")
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const out = path.join(dir, `${name}-${address.toString("hex").slice(0, 8)}.json`)
  fs.writeFileSync(out, JSON.stringify(reading, null, 2) + "\n", { mode: 0o600 })
  console.log(`tapped  ${out}  (chip signed 0x${address.toString("hex")})`)
}

try {
  main()
} catch (e: any) {
  console.error(`error: ${String(e?.message ?? e).split("\n")[0].slice(0, 300)}`)
  process.exit(1)
}
