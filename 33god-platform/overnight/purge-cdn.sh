#!/usr/bin/env bash
# Purge Cloudflare's cache for 33god.delo.sh (the front page and the tour).
#
# The site is a live bind mount, so a saved file is already live at the origin. The edge is the only place a
# stale copy can hide: js, css and images are cached there (for as long as the origin's Cache-Control says, five
# minutes for js/css), html and json never are. Run this after a change you want everyone to see at once.
#
#   ./purge-cdn.sh            purge by hostname (everything cached for 33god.delo.sh); falls back to the site's file URLs
#   ./purge-cdn.sh --files    purge only the URLs of the files under site/ (and "/"), nothing else
#   ./purge-cdn.sh --dry-run  print what would be sent
#
# Credentials: the delo.sh zone id and the account's global API key come from DeLoSecrets through `op`
# (op://DeLoSecrets/Cloudflare). Nothing is written to disk.
set -euo pipefail

HOST="${PURGE_HOST:-33god.delo.sh}"
SITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/site"
MODE="host"; DRY=0
for a in "$@"; do
  case "$a" in
    --files) MODE="files" ;;
    --dry-run) DRY=1 ;;
    -h|--help) sed -n '2,15p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

files_json() {
  # {"files": [...]} chunks of 30 (the limit per call on the free plan), one JSON object per line
  python3 - "$SITE_DIR" "$HOST" <<'PY'
import json, pathlib, sys
site, host = pathlib.Path(sys.argv[1]), sys.argv[2]
urls = [f"https://{host}/"]
for p in sorted(site.rglob("*")):
    if p.is_file():
        rel = p.relative_to(site).as_posix()
        urls.append(f"https://{host}/{rel}")
for i in range(0, len(urls), 30):
    print(json.dumps({"files": urls[i:i + 30]}))
PY
}

if [ "$DRY" = 1 ]; then
  if [ "$MODE" = host ]; then echo "{\"hosts\": [\"$HOST\"]}"; else files_json; fi
  exit 0
fi

ZONE="$(op read 'op://DeLoSecrets/Cloudflare/delo.sh Zone ID')"
KEY="$(op read 'op://DeLoSecrets/Cloudflare/globalAPIToken')"
EMAIL="$(op read 'op://DeLoSecrets/Cloudflare/username')"
API="https://api.cloudflare.com/client/v4/zones/$ZONE/purge_cache"

post() {
  curl -s -X POST "$API" -H "X-Auth-Email: $EMAIL" -H "X-Auth-Key: $KEY" -H "Content-Type: application/json" --data "$1"
}
ok() { python3 -c 'import json,sys; d=json.load(sys.stdin); print("ok" if d.get("success") else "FAILED " + json.dumps(d.get("errors")))'; }

if [ "$MODE" = host ]; then
  r="$(post "{\"hosts\": [\"$HOST\"]}" | ok)"
  echo "purge by hostname ($HOST): $r"
  [ "$r" = ok ] && exit 0
  echo "hostname purge refused; purging the site's file URLs instead" >&2
fi

n=0; bad=0
while IFS= read -r body; do
  n=$((n + 1))
  r="$(post "$body" | ok)"
  [ "$r" = ok ] || bad=$((bad + 1))
  echo "purge files, batch $n: $r"
done < <(files_json)
[ "$bad" = 0 ]
