#!/usr/bin/env bash
# The test passport authorities: made-up states (Gondor, Rohan, the Shire, …) that issue passports
# for made-up people, for testing without a real passport. See zk/README.md, "Test authorities".
#
#   zk/authority.sh init    make the keys and certificates of any realm that has none
#   zk/authority.sh env     write the registry file and print how to start Souspli with it
#
# Private keys go in $MIDDLE_EARTH_DIR (default ~/nfcid-private/middle-earth), never in this
# repository; the state certificates go in trust-test/middle-earth/.
set -euo pipefail

case "${1:-}" in
  init | env) ;;
  *)
    sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
    exit 2
    ;;
esac
HERE=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=zk/setup.sh
. "$HERE/setup.sh" >&2
DATA=${MIDDLE_EARTH_DIR:-$HOME/nfcid-private/middle-earth}
TEST_TRUST=$(realpath -m "$HERE/../trust-test/middle-earth")
mkdir -p "$DATA"
chmod 700 "$DATA"

(cd "$ZKP_DIR" && npx tsx nfcid-local/authority.ts "$1" "$DATA" "$TEST_TRUST" 2> >(grep -vE 'DEP0205|trace-deprecation' >&2)) || die "authority $1 failed"
if [ "$1" = init ]; then
  (cd "$TEST_TRUST" && sha256sum csca-*.pem >SHA256SUMS && chmod 644 SHA256SUMS)
  chmod 755 "$TEST_TRUST" "$TEST_TRUST/.."
fi
