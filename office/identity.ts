// The office's Souspli identity: one secp256k1 key, kept as hex in a file only its owner can
// read. It signs the office's letters (eth-eip191, as Souspli's keyring does), and the relay key
// Souspli derives from it opens the letters sealed to the office and signs its public posts.
// After ~/newsread/src/identity.ts.
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { buildThingEvent, conversationKey, fromHex, keccak_256, nip44Decrypt, schnorr, secp256k1, sha256, toHex, type NostrEvent, type Signer, type Unsealer } from './souspli.js'

function ethAddress(priv: Uint8Array): Uint8Array {
  const uncompressed = secp256k1.Point.fromBytes(secp256k1.getPublicKey(priv, true)).toBytes(false)
  return keccak_256(uncompressed.subarray(1)).subarray(12)
}

/** EIP-191 personal_sign: r ‖ s ‖ v, v = recovery + 27. */
function personalSign(priv: Uint8Array, message: Uint8Array): Uint8Array {
  const prefix = new TextEncoder().encode(`\x19Ethereum Signed Message:\n${message.length}`)
  const buf = new Uint8Array(prefix.length + message.length)
  buf.set(prefix, 0)
  buf.set(message, prefix.length)
  const recd = secp256k1.sign(keccak_256(buf), priv, { prehash: false, format: 'recovered' })
  const out = new Uint8Array(65)
  out.set(recd.subarray(1, 65), 0)
  out[64] = recd[0]! + 27
  return out
}

export interface Identity {
  /** 40 hex, lower case. */
  address: string
  signer: Signer
  /** The key letters to this identity are sealed to (x-only, 32 bytes). */
  encKey: Uint8Array
  unsealer: Unsealer
  /** A relay event for a PUBLIC letter, signed by this identity's relay key. */
  publicEvent(input: Parameters<typeof buildThingEvent>[0]): Promise<NostrEvent>
}

export function identityFromKey(priv: Uint8Array): Identity {
  // The relay key exactly as Souspli derives it (src/shell/keyring): the hash of a signature
  // over this fixed text.
  const nostrPriv = sha256(personalSign(priv, new TextEncoder().encode('thing-nostr-derivation-v1')))
  return {
    address: toHex(ethAddress(priv)),
    signer: { scheme: 'eth-eip191', pubkey: ethAddress(priv), sign: async (input: Uint8Array) => personalSign(priv, input) },
    encKey: schnorr.getPublicKey(nostrPriv),
    unsealer: {
      unwrap(epk: Uint8Array, wrap: Uint8Array): Uint8Array | null {
        try {
          const ck = nip44Decrypt(wrap, conversationKey(nostrPriv, epk))
          return ck.length === 32 ? ck : null
        } catch {
          return null
        }
      }
    },
    publicEvent: (input) => buildThingEvent(input, nostrPriv)
  }
}

export const newKey = (): Uint8Array => secp256k1.utils.randomSecretKey()

/** Read the key file, or make one (folder 0700, file 0600). Refuses a file others can read. */
export function loadOrCreateIdentity(file: string): { identity: Identity; created: boolean } {
  if (existsSync(file)) {
    if ((statSync(file).mode & 0o077) !== 0) throw new Error(`${file} is readable by others; run: chmod 600 ${file}`)
    const hex = readFileSync(file, 'utf8').trim()
    if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error(`${file} does not hold a 32-byte hex key`)
    return { identity: identityFromKey(fromHex(hex)), created: false }
  }
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const priv = newKey()
  writeFileSync(file, toHex(priv) + '\n', { mode: 0o600 })
  chmodSync(file, 0o600)
  return { identity: identityFromKey(priv), created: true }
}
