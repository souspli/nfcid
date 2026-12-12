/**
 * Shared by witness.ts and package.ts: loads an NFC ID passport export and the CSCA trust
 * directory into the shapes zkPassport's input builders take. Runs from inside a zkPassport
 * circuits checkout (see setup.sh). Never prints passport data.
 */
import fs from "fs"
import path from "path"
import { AsnParser } from "@peculiar/asn1-schema"
import { Certificate } from "@peculiar/asn1-x509"
import {
  Binary,
  calculatePackagedCertificatesRoot,
  getAuthorityKeyId,
  getCertificateIssuerCountry,
  getCscaForPassportAsync,
  getKeySize,
  getPrivateKeyUsagePeriod,
  getRSAInfo,
  getSignatureAlgorithmType,
  getSubjectKeyId,
  packLeBytesAndHashPoseidon2,
  type PackagedCertificate,
  type PackagedCertificatesFile,
} from "@zkpassport/utils"
import { TestHelper, convertPemToPackagedCertificateV1 } from "../src/ts/test-helper"

/** EF.SOD is `77 len ContentInfo`; zkPassport's reader wants the bare ContentInfo. */
function unwrapSod(b: Buffer): Buffer {
  if (b[0] !== 0x77) throw new Error("EF.SOD must start with tag 77")
  let i = 1
  let len = b[i++]
  if (len & 0x80) {
    const n = len & 0x7f
    len = 0
    for (let k = 0; k < n; k++) len = (len << 8) | b[i++]
  }
  return b.subarray(i, i + len)
}

/**
 * zkPassport's registry root covers a timestamp as well as the certificates. A verifier can only
 * pin a root that is reproducible, so the trust set carries a fixed one: the day it was checked
 * against the German master list (2026-11-17 00:00 UTC). Change it when trust/ changes.
 */
export const TRUST_SET_TIMESTAMP = 1794873600

/** Shortens a hash for logging. */
export const short = (v: unknown) => {
  const s = typeof v === "bigint" ? "0x" + v.toString(16) : String(v)
  return s.length > 18 ? s.slice(0, 10) + "…" + s.slice(-6) : s
}

/**
 * A test authority's certificate (authority.ts) as a registry entry. The circuits want the state
 * certificate's country to be the passport's issuing state, and a made-up state has no ISO
 * two-letter code for zkPassport's converter to look up, so these certificates carry the
 * three-letter code itself and are converted here: the same fields, RSA keys only.
 */
async function packagedTestCertificate(der: Uint8Array, cert: Certificate, country: string): Promise<PackagedCertificate> {
  const key = cert.tbsCertificate.subjectPublicKeyInfo
  const rsa = getRSAInfo(key)
  return {
    country,
    signature_algorithm: getSignatureAlgorithmType(cert),
    validity: {
      not_before: Math.floor(cert.tbsCertificate.validity.notBefore.getTime().getTime() / 1000),
      not_after: Math.floor(cert.tbsCertificate.validity.notAfter.getTime().getTime() / 1000),
    },
    authority_key_identifier: getAuthorityKeyId(cert),
    subject_key_identifier: getSubjectKeyId(cert),
    private_key_usage_period: getPrivateKeyUsagePeriod(cert),
    fingerprint: `0x${(await packLeBytesAndHashPoseidon2(der)).toString(16).padStart(64, "0")}`,
    public_key: { type: "RSA", modulus: `0x${rsa.modulus.toString(16)}`, exponent: Number(rsa.exponent), key_size: getKeySize(key) },
  } as PackagedCertificate
}

async function packaged(pem: string): Promise<PackagedCertificate> {
  const der = new Uint8Array(Buffer.from(pem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, ""), "base64"))
  const cert = AsnParser.parse(der, Certificate)
  const country = getCertificateIssuerCountry(cert)
  return country?.length === 3 ? packagedTestCertificate(der, cert, country) : convertPemToPackagedCertificateV1(pem)
}

/** A certificate registry made of one directory's PEM files. */
export async function registryOf(dir: string): Promise<PackagedCertificatesFile> {
  const certs: PackagedCertificatesFile = {
    version: 1,
    timestamp: TRUST_SET_TIMESTAMP,
    root: "",
    certificates: [],
    masterlists: [],
    revocations: [],
  }
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".pem")).sort()) {
    certs.certificates.push(await packaged(fs.readFileSync(path.join(dir, f), "utf8")))
  }
  certs.root = await calculatePackagedCertificatesRoot(certs)
  return certs
}

/**
 * The passport from an export, in a TestHelper holding a certificate registry from `trustDir`.
 * `trustDir` either holds PEM files itself, or one folder of them per state (trust/canada,
 * trust/netherlands). Each state is a registry of its own, so adding a state never changes the
 * root a verifier pinned for another; the one that signed this passport is picked.
 */
export async function loadPassport(exportPath: string, trustDir: string) {
  const exp = JSON.parse(fs.readFileSync(exportPath, "utf8"))
  const dg1 = Binary.from(new Uint8Array(Buffer.from(exp.files["DG1"], "base64")))
  const sod = Binary.from(new Uint8Array(unwrapSod(Buffer.from(exp.files["EF.SOD"], "base64"))))

  const helper = new TestHelper()
  await helper.loadPassport(dg1, sod)

  const here = fs.readdirSync(trustDir)
  const dirs = here.some((f) => f.endsWith(".pem"))
    ? [trustDir]
    : here.map((f) => path.join(trustDir, f)).filter((f) => fs.statSync(f).isDirectory()).sort()
  for (const dir of dirs) {
    const certs = await registryOf(dir)
    const dsc = (helper.passport as any).sod.certificate
    if (dirs.length > 1 && !(await getCscaForPassportAsync(dsc, certs.certificates))) continue
    helper.setCertificates(certs)
    return { helper, certs, state: path.basename(dir) }
  }
  throw new Error(`no state certificate under ${trustDir} signed this passport's document signer`)
}
