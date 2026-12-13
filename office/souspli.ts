// The only module that reaches into the Souspli checkout beside this repository (../../souspli,
// as ~/suiiuris does). Everything else imports Souspli's letter format and relay code from here.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export {
  admitBundle,
  buildBundle,
  buildSealedBundle,
  cborToJs,
  conversationKey,
  hash,
  jsToCbor,
  nip44Decrypt,
  parseBundle,
  toHex,
  fromHex
} from '../../souspli/src/format/index.js'
export type { AdmissionResult, Signer, Unsealer } from '../../souspli/src/format/index.js'
export { buildSealedEvent, buildThingEvent, eventId, NOSTR_ENC_SCHEME, SEALED_TYPE, MAX_INLINE_BUNDLE } from '../../souspli/src/shell/nostr/event.js'
export type { NostrEvent, ParsedThingEvent } from '../../souspli/src/shell/nostr/event.js'
export { NostrService } from '../../souspli/src/shell/nostr/index.js'
export { schnorr, secp256k1 } from '../../souspli/node_modules/@noble/curves/secp256k1.js'
export { sha256 } from '../../souspli/node_modules/@noble/hashes/sha2.js'
export { keccak_256 } from '../../souspli/node_modules/@noble/hashes/sha3.js'

const sample = (name: string): Uint8Array => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../souspli/samples/${name}`, import.meta.url))))

/** Souspli's own Passport and Name tag programs. A type is the hash of its program, so these
 *  bytes are what makes the office's letters the built-in types in a reader's app. */
export const passportProgram = (): Uint8Array => sample('passport.html')
export const nametagProgram = (): Uint8Array => sample('nametag.html')

/** The request form: this repository's own letter type. */
export const requestProgram = (): Uint8Array => new Uint8Array(readFileSync(fileURLToPath(new URL('./request.html', import.meta.url))))
export const REQUEST_TYPE = 'middle-earth-passport-request'
