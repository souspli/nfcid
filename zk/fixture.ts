/**
 * Makes a synthetic passport for tests: a made-up person under a made-up state certificate, built
 * with zkPassport's own passport generator. Writes, into <out-dir>:
 *
 *   export.json     the same shape the NFC ID app exports (DG1 and EF.SOD)
 *   trust/csca.pem  the made-up state certificate, a trust directory for package.ts
 *
 * Nothing here comes from a real passport, so the outputs (and proofs made from them) are safe
 * to commit as test fixtures. The certificates are RSA PKCS#1 v1.5 with SHA-256, CSCA 4096 bits
 * and document signer 2048 bits, which needs these circuits in place of the Canadian ones:
 *
 *   circuit: "sig_check_dsc_tbs_700_rsa_pkcs_4096_sha256"
 *   circuit: "sig_check_id_data_tbs_700_rsa_pkcs_2048_sha256"
 *
 *   npx tsx nfcid-local/fixture.ts <out-dir>
 */
import fs from "fs"
import path from "path"
import { generateSigningCertificates } from "@zkpassport/utils/passport-generator"
import { syntheticExport } from "./sod"

const outDir = process.argv[2]
if (!outDir) {
  console.error("usage: fixture.ts <out-dir>")
  process.exit(2)
}

// TD3, two lines of 44. Born 1988-11-12, expires 2040-01-01, citizen of Australia.
const MRZ = "P<AUSSILVERHAND<<JOHNNY<<<<<<<<<<<<<<<<<<<<<" + "PA12345673AUS8811125M4001013<<<<<<<<<<<<<<02"

async function main() {
  const { cscPem, dsc, dscKeys } = await generateSigningCertificates({
    cscSigningHashAlgorithm: "SHA-256",
    cscKeyType: "RSA",
    cscKeySize: 4096,
    dscSigningHashAlgorithm: "SHA-256",
    dscKeyType: "RSA",
    dscKeySize: 2048,
  } as any)
  const exp = await syntheticExport(MRZ, dsc, dscKeys)

  fs.mkdirSync(path.join(outDir, "trust"), { recursive: true })
  fs.writeFileSync(path.join(outDir, "export.json"), JSON.stringify(exp, null, 2) + "\n")
  fs.writeFileSync(path.join(outDir, "trust", "csca.pem"), cscPem)
  console.log(`synthetic passport written to ${outDir}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
