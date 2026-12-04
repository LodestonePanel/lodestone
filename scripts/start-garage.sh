#!/usr/bin/env bash
# Compatibility wrapper; the implementation lives in start-garage.mjs so the
# same code runs on Windows and Linux via `moon run root:garage`.
set -euo pipefail
exec node "$(dirname "${BASH_SOURCE[0]}")/start-garage.mjs" "$@"
