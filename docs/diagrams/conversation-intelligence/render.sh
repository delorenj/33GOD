#!/usr/bin/env bash
set -euo pipefail
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
for source in "$here"/*.dot; do
  dot -Tsvg "$source" -o "${source%.dot}.svg"
  dot -Tpng "$source" -o "${source%.dot}.png"
done
