#!/usr/bin/env bash
# Print the certificate registry made of one directory's PEM files, as JSON: what a prover needs
# to prove a passport signed under those certificates. For a test state's certificate, mostly;
# the registries of the states in trust/ are written by zk/app-assets.sh.
#
#   zk/registry.sh <dir-of-pem-files> > registry.json
set -euo pipefail
[ $# -eq 1 ] || { sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
DIR=$(realpath "$1")
HERE=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=zk/setup.sh
. "$HERE/setup.sh" >&2
(cd "$ZKP_DIR" && npx tsx nfcid-local/registry.ts "$DIR" 2> >(grep -vE 'DEP0205|trace-deprecation' >&2)) || die "could not build the registry"
