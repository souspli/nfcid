/**
 * Prints the certificate registry made of one directory's PEM files, in zkPassport's packaged
 * form: what a prover needs to prove a passport of that state. Run through `zk/registry.sh`.
 */
import { registryOf } from "./common"

registryOf(process.argv[2])
  .then((r) => console.log(JSON.stringify(r)))
  .catch((e) => {
    console.error(`error: ${String(e?.message ?? e).split("\n")[0].slice(0, 200)}`)
    process.exit(1)
  })
