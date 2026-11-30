#!/usr/bin/env bash
# Write what an app needs to make proof packages by itself: the circuits, the part of the
# reference string they need, and the certificate registry of each state in trust/.
#
#   zk/app-assets.sh <out-dir>
#
# About 46 MB. Nothing in it comes from a passport. See zk/README.md.
set -euo pipefail

if [ $# -lt 1 ]; then
  sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
fi
OUT=$(realpath -m "$1")
HERE=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=zk/setup.sh
. "$HERE/setup.sh"
umask 022 # nothing here is private

[ -f "$HOME/.bb-crs/bn254_g1.dat" ] || die "no reference string in ~/.bb-crs yet: make one proof first (zk/fixture.sh)"
mkdir -p "$OUT"
(cd "$ZKP_DIR" && npx tsx nfcid-local/app-assets.ts "$TRUST" "$OUT" 2>&1 | grep -vE 'DEP0205|trace-deprecation') || die "could not write the assets"
