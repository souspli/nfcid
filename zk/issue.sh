#!/usr/bin/env bash
# Issue a test passport from one of the made-up authorities (zk/authority.sh init makes them).
#
#   zk/issue.sh <REALM> --surname S --given G --born YYYY-MM-DD --sex M|F|X
#               [--expires YYYY-MM-DD] [--number XX0000001] [--renew]
#   zk/issue.sh --cast      a standing cast: adults of each realm, a minor, an expired passport
#
# Realms: GON Gondor, ROH Rohan, SHR the Shire, RIV Rivendell, ERB Erebor, MOR Mordor.
# Passports are written to $MIDDLE_EARTH_DIR/passports (default ~/nfcid-private/middle-earth),
# in the reader app's export format. Someone who already has one keeps it; --renew issues another.
set -euo pipefail

if [ $# -lt 1 ]; then
  sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
fi
HERE=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=zk/setup.sh
. "$HERE/setup.sh" >&2
DATA=${MIDDLE_EARTH_DIR:-$HOME/nfcid-private/middle-earth}
TEST_TRUST=$(realpath -m "$HERE/../trust-test/middle-earth")

(cd "$ZKP_DIR" && npx tsx nfcid-local/issue.ts "$DATA" "$TEST_TRUST" "$@" 2> >(grep -vE 'DEP0205|trace-deprecation' >&2)) || die "nothing issued"
