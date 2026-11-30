/**
 * Writes what an app needs to make proof packages by itself, with no toolchain and no network:
 *
 *   <out>/circuits/<name>.json   each circuit's ABI and bytecode (nothing else from the artifact)
 *   <out>/g1.dat                 the start of the BN254 reference string: as many points as the
 *                                largest of those circuits needs
 *   <out>/registries.json        one certificate registry per state in trust/
 *   <out>/manifest.json          SHA-256 of every file above, and each circuit's verification key
 *
 * Every circuit's key is checked against zkPassport's own list for this release, so a circuit
 * compiled differently is refused here and not found out later by a verifier.
 *
 * Run through `zk/app-assets.sh <out-dir>`. Contains no passport data.
 */
import crypto from "crypto"
import { execFileSync } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"
import { Barretenberg, UltraHonkBackend } from "@aztec-foundation/bb.js"
import { poseidon2HashAsync } from "@zkpassport/poseidon2"
import circuitManifest from "../src/ts/tests/fixtures/circuit-manifest.json"
import { registryOf } from "./common"

/**
 * The circuits an app proves with. The chain circuits are the ones the passports seen so far
 * need; another passport may need one that is not here, and the app says so by name.
 */
export const APP = [
  // What is proved about the holder.
  { circuit: "bind" },
  { circuit: "compare_age" },
  { circuit: "inclusion_check_nationality" },
  // The chip's data against the document signer's signature.
  { circuit: "data_check_integrity_sa_sha256_dg_sha256" },
  // Canada: RSA-PSS, a 4096-bit state key, a 2048-bit or 3072-bit document signer.
  { circuit: "sig_check_dsc_tbs_1000_rsa_pss_4096_sha256" },
  { circuit: "sig_check_id_data_tbs_1000_rsa_pss_2048_sha256" },
  { circuit: "sig_check_dsc_tbs_1200_rsa_pss_4096_sha256" },
  { circuit: "sig_check_id_data_tbs_1200_rsa_pss_3072_sha256" },
  // The Netherlands: RSA PKCS#1, 4096-bit keys.
  { circuit: "sig_check_dsc_tbs_1200_rsa_pkcs_4096_sha256" },
  { circuit: "sig_check_id_data_tbs_1200_rsa_pkcs_4096_sha256" },
  // The synthetic passports of zk/fixture.sh.
  { circuit: "sig_check_dsc_tbs_700_rsa_pkcs_4096_sha256" },
  { circuit: "sig_check_id_data_tbs_700_rsa_pkcs_2048_sha256" },
]

const TARGET = { verifierTarget: "noir-recursive" } as const
/** A circuit's size in gates, as bb counts it for this kind of proof. */
const gates = (circuit: string): number =>
  JSON.parse(execFileSync("bb", ["gates", "-b", `target/${circuit}.json`, "-t", TARGET.verifierTarget], { stdio: ["ignore", "pipe", "ignore"] }).toString()).functions[0].circuit_size
const sha256 = (b: Uint8Array | string) => crypto.createHash("sha256").update(b).digest("hex")
const asFields = (b: Uint8Array) => Buffer.from(b).toString("hex").match(/.{1,64}/g)!.map((x) => BigInt("0x" + x))

async function main() {
  const [trust, out] = process.argv.slice(2)
  if (!trust || !out) throw new Error("usage: app-assets.ts <trust-dir> <out-dir>")
  fs.mkdirSync(path.join(out, "circuits"), { recursive: true })
  const files: Record<string, string> = {}
  const vkeys: Record<string, string> = {}
  let largest = 0
  const put = (name: string, bytes: Uint8Array | string) => {
    fs.writeFileSync(path.join(out, name), bytes)
    files[name] = sha256(bytes)
  }

  const api = await Barretenberg.new({ threads: Math.min(os.cpus().length, 16) })
  try {
    for (const { circuit } of APP) {
      const program = JSON.parse(fs.readFileSync(`target/${circuit}.json`, "utf8"))
      const vk = await new UltraHonkBackend(program.bytecode, api).getVerificationKey(TARGET)
      const hash = await poseidon2HashAsync(asFields(vk))
      if (BigInt((circuitManifest as any).circuits[circuit]?.hash ?? 0) !== hash) {
        throw new Error(`${circuit}: its key is not the one in zkPassport's circuit registry ${circuitManifest.version}`)
      }
      vkeys[circuit] = Buffer.from(vk).toString("base64")
      put(`circuits/${circuit}.json`, JSON.stringify({ abi: program.abi, bytecode: program.bytecode }))
      const size = gates(circuit)
      largest = Math.max(largest, size)
      console.log(`${circuit}: ${size} gates, key matches zkPassport ${circuitManifest.version}`)
    }
  } finally {
    await api.destroy()
  }

  // A prover needs as many points as the largest circuit's size rounded up to a power of two,
  // and one more. bb keeps the reference string as raw points, 64 bytes each, from the first.
  const POINTS = 2 ** Math.ceil(Math.log2(largest)) + 1
  const crs = path.join(os.homedir(), ".bb-crs", "bn254_g1.dat")
  const fd = fs.openSync(crs, "r")
  const g1 = Buffer.alloc(POINTS * 64)
  if (fs.readSync(fd, g1, 0, g1.length, 0) !== g1.length) throw new Error(`${crs} is shorter than ${POINTS} points`)
  fs.closeSync(fd)
  put("g1.dat", g1)

  const registries: Record<string, unknown> = {}
  for (const state of fs.readdirSync(trust).sort()) {
    const dir = path.join(trust, state)
    if (!fs.statSync(dir).isDirectory()) continue
    registries[state] = await registryOf(dir)
  }
  put("registries.json", JSON.stringify(registries))

  const manifest = { circuits: circuitManifest.version, target: TARGET.verifierTarget, points: POINTS, files, vkeys }
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n")
  const total = Object.keys(files).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0)
  console.log(`${Object.keys(files).length} files, ${(total / 1e6).toFixed(1)} MB, written to ${out}`)
}

main().catch((e) => {
  console.error(`error: ${String(e?.message ?? e).split("\n")[0].slice(0, 200)}`)
  process.exit(1)
})
