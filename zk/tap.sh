#!/usr/bin/env bash
# "Tap" a test passport for a Souspli address: its simulated chip signs that address, as a real
# passport's chip does when the reader app has the address filled in.
#
#   zk/tap.sh <passport name or file> <0x address>
#   zk/tap.sh shr-baggins-frodo 0x0acc…f5af
#
# Writes $MIDDLE_EARTH_DIR/readings/<name>-<start of the address>.json (default
# ~/nfcid-private/middle-earth), in the reader app's export format: the file Souspli's Passport
# letter takes, and the proof tools too.
set -euo pipefail

if [ $# -ne 2 ]; then
  sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
fi
HERE=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=zk/setup.sh
. "$HERE/setup.sh" >&2
DATA=${MIDDLE_EARTH_DIR:-$HOME/nfcid-private/middle-earth}

(cd "$ZKP_DIR" && npx tsx nfcid-local/tap.ts "$DATA" "$1" "$2" 2> >(grep -vE 'DEP0205|trace-deprecation' >&2)) || die "not tapped"
