/**
 * The test passport authorities: one made-up state certificate (CSCA) and one document signer per
 * realm in realms.ts. Private keys stay in <data-dir>/keys; only the state certificates go to the
 * trust directory, which is one certificate registry for all the realms.
 *
 *   npx tsx nfcid-local/authority.ts init <data-dir> <trust-dir>   make what is missing
 *   npx tsx nfcid-local/authority.ts env  <data-dir> <trust-dir>   registry file, and how to start Souspli
 *
 * A certificate's country (C=) is the realm's three-letter code, the one in its passports: the
 * circuits want the two to be the same. A real certificate has an ISO two-letter code there;
 * common.ts reads these as they are.
 *
 * RSA PKCS#1 v1.5 with SHA-256, CSCA 4096 bits, document signer 2048 bits: the same as
 * fixture.ts, so the same two circuits prove these passports.
 */
import { createHash } from "crypto"
import fs from "fs"
import path from "path"
import { AsnConvert } from "@peculiar/asn1-schema"
import { Certificate } from "@peculiar/asn1-x509"
import { generateCertificate, generateRsaKeyPair, saveKeypairToFile } from "@zkpassport/utils/passport-generator"
import { registryOf } from "./common"
import { REALMS } from "./realms"

const CN = "2.5.4.3"
const O = "2.5.4.10"
const C = "2.5.4.6"

const pem = (cert: Certificate) =>
  `-----BEGIN CERTIFICATE-----\n${Buffer.from(AsnConvert.serialize(cert)).toString("base64").match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----\n`

export function readCertificate(file: string): Certificate {
  const der = Buffer.from(fs.readFileSync(file, "utf8").replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, ""), "base64")
  return AsnConvert.parse(der, Certificate)
}

/** Where one realm's files are. */
export function realmFiles(dataDir: string, trustDir: string, code: string) {
  const c = code.toLowerCase()
  return {
    cscaKey: path.join(dataDir, "keys", `${c}-csca.json`),
    dscKey: path.join(dataDir, "keys", `${c}-dsc.json`),
    dscPem: path.join(dataDir, "keys", `${c}-dsc.pem`),
    cscaPem: path.join(trustDir, `csca-${c}.pem`),
  }
}

async function init(dataDir: string, trustDir: string) {
  fs.mkdirSync(path.join(dataDir, "keys"), { recursive: true, mode: 0o700 })
  fs.mkdirSync(trustDir, { recursive: true })
  for (const [code, realm] of Object.entries(REALMS)) {
    const f = realmFiles(dataDir, trustDir, code)
    const have = [f.cscaKey, f.dscKey, f.dscPem, f.cscaPem].filter((p) => fs.existsSync(p)).length
    if (have === 4) {
      console.log(`${code}  ${realm.name}: already there`)
      continue
    }
    // A realm with some files and not others would get a new key, and with it a new registry root.
    if (have > 0) throw new Error(`${code} is half there (keys in ${dataDir}/keys, certificate in ${trustDir}); put back what is missing or remove all four files`)

    const cscaKeys = await generateRsaKeyPair(4096, "SHA-256")
    const dscKeys = await generateRsaKeyPair(2048, "SHA-256")
    const cscaId = createHash("sha256").update(cscaKeys.publicKey).digest()
    const issuer = [
      { type: CN, value: `${realm.name} Test CSCA` },
      { type: O, value: realm.authority },
      { type: C, value: code },
    ]
    const csca = await generateCertificate({
      subject: issuer,
      issuer,
      publicKey: cscaKeys.publicKey,
      signingKeyPair: cscaKeys,
      isCA: true,
      validityYears: 20,
      serialNumber: new Uint8Array([1]),
      subjectKeyIdentifier: cscaId,
      hashAlgorithm: "SHA-256",
    })
    const dsc = await generateCertificate({
      subject: [
        { type: CN, value: `${realm.name} Test Document Signer` },
        { type: C, value: code },
      ],
      issuer,
      publicKey: dscKeys.publicKey,
      signingKeyPair: cscaKeys,
      isCA: false,
      validityYears: 10,
      serialNumber: new Uint8Array([2]),
      subjectKeyIdentifier: createHash("sha256").update(dscKeys.publicKey).digest(),
      authorityKeyIdentifier: cscaId,
      hashAlgorithm: "SHA-256",
    })
    const tbs = AsnConvert.serialize(dsc.tbsCertificate).byteLength
    if (tbs > 700) throw new Error(`${code}: the document signer certificate body is ${tbs} bytes, over the 700 the circuits take`)

    saveKeypairToFile(cscaKeys, f.cscaKey, "SHA-256")
    saveKeypairToFile(dscKeys, f.dscKey, "SHA-256")
    fs.chmodSync(f.cscaKey, 0o600)
    fs.chmodSync(f.dscKey, 0o600)
    fs.writeFileSync(f.dscPem, pem(dsc))
    fs.writeFileSync(f.cscaPem, pem(csca), { mode: 0o644 })
    fs.chmodSync(f.cscaPem, 0o644)
    console.log(`${code}  ${realm.name}: made (${realm.authority})`)
  }
}

async function env(dataDir: string, trustDir: string) {
  const registry = await registryOf(trustDir)
  // Public, and the same bytes every time: in the trust folder, so a tester can download it.
  const file = path.join(trustDir, "registry.json")
  fs.writeFileSync(file, JSON.stringify(registry) + "\n", { mode: 0o644 })
  fs.chmodSync(file, 0o644)
  const root = "0x" + BigInt(registry.root).toString(16).padStart(64, "0")
  console.log(`# ${registry.certificates.length} test certificates, one registry. Start Souspli with:`)
  console.log(`SHELL_PASSPORT_TEST_ROOT=${root}`)
  console.log(`SHELL_PROVING_TEST_REGISTRY=${file}`)
}

async function main() {
  const [cmd, dataDir, trustDir] = process.argv.slice(2)
  if (!dataDir || !trustDir || (cmd !== "init" && cmd !== "env")) {
    console.error("usage: authority.ts init|env <data-dir> <trust-dir>")
    process.exit(2)
  }
  await (cmd === "init" ? init(dataDir, trustDir) : env(dataDir, trustDir))
}

// Only when run, not when issue.ts imports the helpers.
if (process.argv[1]?.endsWith("authority.ts")) {
  main().catch((e) => {
    console.error(`error: ${String(e?.message ?? e).split("\n")[0].slice(0, 300)}`)
    process.exit(1)
  })
}
