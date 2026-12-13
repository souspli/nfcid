#!/usr/bin/env bash
# The Middle-earth passport office: a Souspli identity that answers passport request forms with
# test passports. See office/README.md.
#
#   office/office.sh init       make the office's identity and print its address
#   office/office.sh publish    post its name tag and the blank request form, publicly, once
#   office/office.sh serve      read requests from the relay and answer them, until stopped
#   office/office.sh once       answer what is waiting, then stop
#   office/office.sh status     what has been issued, and to whom
#
# Environment: MIDDLE_EARTH_DIR (default ~/nfcid-private/middle-earth), OFFICE_RELAY (default
# wss://relay.souspli.org), SOUSPLI_DIR is fixed: a Souspli checkout beside this repository.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
TSX="$HERE/../../souspli/node_modules/.bin/tsx"
[ -x "$TSX" ] || { echo "error: no Souspli checkout with its dependencies installed at $HERE/../../souspli" >&2; exit 1; }
exec "$TSX" "$HERE/serve.ts" "$@"
