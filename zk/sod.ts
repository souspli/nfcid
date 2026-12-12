/**
 * Builds a synthetic passport in the shape the NFC ID app exports: DG1 from a machine-readable
 * zone, and an EF.SOD over it signed by a document signer key (RSA PKCS#1 v1.5, SHA-256), with
 * zkPassport's own passport generator. Shared by fixture.ts and issue.ts.
 *
 * With a chip key, the passport also gets DG15 (that key, for Active Authentication) and its hash
 * in the EF.SOD, as a real chip that can sign has.
 */
import { createHash } from "crypto"
import { OctetString } from "@peculiar/asn1-schema"
import { AlgorithmIdentifier, type Certificate } from "@peculiar/asn1-x509"
import { id_sha256WithRSAEncryption } from "@peculiar/asn1-rsa"
import { Binary } from "@zkpassport/utils"
import { generateSod, signSod, wrapSodInContentInfo, type KeyPair } from "@zkpassport/utils/passport-generator"
import { serializeAsn } from "../src/ts/utils"

function wrap77(contentInfo: Uint8Array): Buffer {
  const n = contentInfo.length
  if (n < 0x100 || n > 0xffff) throw new Error("unexpected SOD size")
  return Buffer.concat([Buffer.from([0x77, 0x82, n >> 8, n & 0xff]), contentInfo])
}

/** One DER element: tag, length, contents. */
function der(tag: number, ...parts: Uint8Array[]): Buffer {
  const body = Buffer.concat(parts)
  const n = body.length
  const len = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff]
  return Buffer.concat([Buffer.from([tag, ...len]), body])
}

/** The elements inside a DER element's contents, each whole (tag and length included). */
function elements(b: Uint8Array): Buffer[] {
  const out: Buffer[] = []
  for (let i = 0; i < b.length; ) {
    let len = b[i + 1]
    let head = 2
    if (len & 0x80) {
      head += len & 0x7f
      len = 0
      for (let k = 2; k < head; k++) len = (len << 8) | b[i + k]
    }
    out.push(Buffer.from(b.subarray(i, i + head + len)))
    i += head + len
  }
  return out
}
/** What is inside one DER element. */
const contents = (el: Uint8Array) => el.subarray(el[1] & 0x80 ? 2 + (el[1] & 0x7f) : 2)

/**
 * Adds a data group's hash to the security object zkPassport's generator made (which lists DG1
 * and DG2), and puts the object's new hash in the signed attributes. Before signing only.
 */
function addDataGroup(sod: any, group: number, file: Uint8Array) {
  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest()
  // LDSSecurityObject ::= SEQUENCE { version, hashAlgorithm, SEQUENCE OF DataGroupHash }
  const old = new Uint8Array(sod.encapContentInfo.eContent.single.buffer)
  const [version, algorithm, groups] = elements(contents(old))
  const entry = der(0x30, der(0x02, Buffer.from([group])), der(0x04, sha(file)))
  const eContent = der(0x30, version, algorithm, der(0x30, contents(groups), entry))
  sod.encapContentInfo.eContent.single = new OctetString(eContent)
  const digest = sod.signerInfos[0].signedAttrs.find((a: any) => a.attrType === "1.2.840.113549.1.9.4")
  if (!digest) throw new Error("the generator's SOD has no message digest attribute")
  digest.attrValues = [new Uint8Array(der(0x04, sha(eContent))).buffer]
}

/** DG15 for a chip's public key (SubjectPublicKeyInfo, DER). */
export const dg15Of = (spki: Uint8Array) => der(0x6f, spki)

export async function syntheticExport(mrz: string, dsc: Certificate, dscKeys: KeyPair, chipKey?: Uint8Array) {
  if (mrz.length !== 88) throw new Error("MRZ must be 88 characters")
  const dg1 = Binary.fromHex("615B5F1F58").concat(Binary.from(mrz))
  const { sod } = await generateSod(dg1, [dsc], "SHA-256", new AlgorithmIdentifier({ algorithm: id_sha256WithRSAEncryption }))
  const dg15 = chipKey ? dg15Of(chipKey) : undefined
  if (dg15) addDataGroup(sod, 15, dg15)
  const { sod: signedSod } = await signSod(sod, dscKeys, "SHA-256")
  const contentInfo = new Uint8Array(serializeAsn(wrapSodInContentInfo(signedSod)))
  const files: Record<string, string> = { DG1: Buffer.from(dg1.toUInt8Array()).toString("base64"), "EF.SOD": wrap77(contentInfo).toString("base64") }
  if (dg15) files.DG15 = dg15.toString("base64")
  return { synthetic: true, files }
}
