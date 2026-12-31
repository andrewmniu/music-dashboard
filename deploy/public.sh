#!/usr/bin/env bash
# From the Mac checkout; intentionally build the current UI without touching Git.
set -euo pipefail
cd "$(dirname "$0")/.."
bash -n deploy/public.sh
export PATH="/opt/homebrew/bin:$PATH"
host=playlists-vps
remote() { ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 "$host" "$@"; }
case "${1:-}" in
  --check|--package) check=true ;;
  '') check=false ;;
  *) echo "Usage: bash deploy/public.sh [--check | --package FILE]" >&2; exit 2 ;;
esac
if ! "$check"; then
  ip=$(remote 'set -e; sudo -n true; echo "${SSH_CONNECTION}" | cut -d" " -f3')
  [[ $ip =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Expected direct IPv4 SSH." >&2; exit 1; }
  echo "In https://www.duckdns.org/ register a name and set its IPv4 to $ip."
  echo "This publishes the entire listening history without a login."
  read -r -p 'Enter your full hostname (example: listening-room.duckdns.org): ' domain
  [[ $domain =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.duckdns\.org$ ]] || {
    echo 'Expected a lowercase Duck DNS hostname, without https:// or a trailing slash.' >&2; exit 1;
  }
  python3 - "$domain" "$ip" <<'PY'
import socket, sys
name, addr = sys.argv[1:]
if {r[4][0] for r in socket.getaddrinfo(name, 443, type=socket.SOCK_STREAM)} != {addr}:
    sys.exit("DNS does not match the VPS. Check the IPv4, remove stale AAAA records and retry.")
PY
fi

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/backend" "$stage/deploy"
# Copy only tracked Python sources (+ new public middleware), no local credentials.
git ls-files -- 'backend/app/*.py' > "$stage/sources"
grep -qx 'backend/app/public.py' "$stage/sources" || echo backend/app/public.py >> "$stage/sources"
while IFS= read -r f; do
  [[ -f $f && ! -L $f ]] || exit 1
  mkdir -p "$stage/$(dirname "$f")"
  cp "$f" "$stage/$f"
done < "$stage/sources"
cp backend/requirements.txt "$stage/backend/"
cp deploy/{publish.sh,public.service,Caddyfile,reader.sql} "$stage/deploy/"
bash -n "$stage/deploy/publish.sh"
python3 - "$stage" <<'PYTHON'
from pathlib import Path
import re, sys
stage = Path(sys.argv[1])
uses = set(re.findall(r'v2\.[a-z_]+', '\n'.join(f.read_text() for f in (stage/'backend/app').rglob('*.py'))))
grants = set(re.findall(r'v2\.[a-z_]+', (stage/'deploy/reader.sql').read_text()))
if not uses or uses != grants:
    sys.exit(f"Review SQL allowlist before publishing. Differences: {uses ^ grants}")
PYTHON
(cd backend && venv/bin/python -m unittest discover -s tests)
(cd frontend && node --test tests/*.test.mjs)
npm --prefix frontend run build -- --outDir "$stage/backend/dist" --emptyOutDir
# Only ship the assets used by the production build. No environment files, tests or source maps.
python3 - "$stage" <<'PYTHON'
from pathlib import Path
import sys, tarfile
stage = Path(sys.argv[1])
dist = stage / "backend/dist"
files = [stage / name for name in (stage / "sources").read_text().splitlines()]
files += [stage / "backend/requirements.txt", dist / "index.html"]
files += [dist / icon for icon in ("favicon.svg", "icons.svg") if (dist / icon).is_file()]
files += [p for p in (dist / "assets").rglob("*") if p.is_file() and p.suffix != ".map"]
files += list((stage / "deploy").iterdir())
with tarfile.open(stage / "runtime.tar", "w") as archive:
    for f in files:
        if not f.is_file() or f.is_symlink():
            sys.exit(f"Unexpected release input: {f.name}")
        archive.add(f, arcname=str(f.relative_to(stage)), recursive=False)
PYTHON
tar -tf "$stage/runtime.tar" > "$stage/files"
for f in backend/app/main.py backend/app/public.py backend/app/routers/history.py \
         deploy/publish.sh deploy/reader.sql deploy/Caddyfile deploy/public.service backend/dist/index.html; do
  grep -Fqx "$f" "$stage/files" || { echo "Missing $f in runtime archive." >&2; exit 1; }
done
grep -Eq '^backend/dist/assets/[^/]+\.js$' "$stage/files"
if grep -Eq '(^|/)(\.env.*|venv|node_modules|__pycache__|\.git)(/|$)' "$stage/files"; then
  echo 'Unexpected private file in archive.' >&2
  exit 1
fi
if [[ ${1:-} == --package ]]; then
  [[ $# == 2 && -n $2 && ! -e $2 && ! -L $2 ]] || { echo 'Supply a new archive path.' >&2; exit 2; }
  # The restricted CI endpoint never receives provisioning scripts.
  (cd "$stage" && grep '^backend/' files > app-files &&
    COPYFILE_DISABLE=1 tar -cf ci.tar -T app-files)
  (set -C; cat "$stage/ci.tar" > "$2")
  echo "Tested release written to $2"
  exit 0
fi
if "$check"; then
  echo 'Local build, tests and runtime packaging passed. No SSH or deployment attempted.'
  exit 0
fi

dir=$(remote 'mktemp -d /tmp/music-release.XXXXXXXX')
[[ $dir =~ ^/tmp/music-release\.[a-zA-Z0-9]+$ ]] || exit 1
remote "set -e; cd '$dir'; trap 'rm -rf \"\$PWD\"' EXIT; tar -xf -; bash deploy/publish.sh '$domain'" < "$stage/runtime.tar"
echo "Checking the public site from this Mac..."
curl -fsS --max-time 20 "https://$domain/api/history/bounds" -o /dev/null
curl -fsS --max-time 20 "https://$domain/artists" | cmp - "$stage/backend/dist/index.html"
echo "Live: https://$domain"
