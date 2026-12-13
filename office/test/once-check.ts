// Manual check of the command line: starts a local relay, posts one sealed request to it, and
// prints the relay's address so that `office.sh once` can be run against it.
import { startRelay } from '../../../souspli/test/shell/relay-server.js'
import { identityFromKey, loadOrCreateIdentity, newKey } from '../identity.js'
import { admitBundle, buildSealedBundle, buildSealedEvent, cborToJs, jsToCbor, NostrService, NOSTR_ENC_SCHEME, parseBundle, REQUEST_TYPE, requestProgram } from '../souspli.js'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = process.argv[2]
const relay = await startRelay()
const env = { ...process.env, MIDDLE_EARTH_DIR: dir, OFFICE_RELAY: relay.url }
const sh = fileURLToPath(new URL('../office.sh', import.meta.url))
// Not the Sync kind: the relay lives in this process and must keep answering.
const run = async (cmd: string): Promise<string> => (await promisify(execFile)(sh, [cmd], { env })).stdout
console.log(await run('init'))
const office = loadOrCreateIdentity(join(dir, 'office', 'identity.key')).identity
const me = identityFromKey(newKey())
const nostr = new NostrService()
const got: unknown[] = []
nostr.setHandler((ev) => {
  const r = ev.bundle ? admitBundle(parseBundle(ev.bundle), { unsealer: me.unsealer }) : null
  if (r?.status === 'valid') got.push(r.sealed ? { type: r.manifest.type, official: (cborToJs(r.manifest.args) as any).official?.decision } : { public: r.manifest.type })
})
nostr.connect(relay.url)
nostr.subscribe({ id: 'me', tags: {}, since: 0 })
await new Promise((r) => setTimeout(r, 500))
const tar = await buildSealedBundle(me.signer, [office.encKey], { program: requestProgram(), type: REQUEST_TYPE, args: jsToCbor({ kind: 'new', realm: 'RIV', sex: 'F', age: '50-69' }), enc: { e: NOSTR_ENC_SCHEME, ek: me.encKey } })
await nostr.publishAndWait(await buildSealedEvent(tar, Math.floor(Date.now() / 1000)))
console.log(await run('publish'))
console.log(await run('once'))
console.log(await run('once'))
console.log(await run('status'))
await new Promise((r) => setTimeout(r, 500))
console.log('the tester received:', JSON.stringify(got))
process.exit(0)
