#!/usr/bin/env bash
# Print the certificate-registry root of each state in trust/: what a verifier pins to accept
# proofs from that state's passports. A root changes only when that state's folder does.
#
#   zk/registry-roots.sh
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=zk/setup.sh
. "$HERE/setup.sh" >&2
(cd "$ZKP_DIR" && npx tsx nfcid-local/registry-roots.ts "$TRUST" 2> >(grep -vE 'DEP0205|trace-deprecation' >&2)) || die "could not compute the roots"
