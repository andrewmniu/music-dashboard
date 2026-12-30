#!/usr/bin/env bash
# Build a committed dashboard and send runtime files only, never .env or Git history.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -n $(git status --porcelain -- backend/app backend/requirements.txt frontend deploy) ]]; then
  echo 'Commit the dashboard and deployment files first.' >&2
  exit 1
fi
host=playlists-vps
remote() { ssh -o BatchMode=yes -o StrictHostKeyChecking=yes "$host" "$@"; }
remote 'test "$(id -un)" = andrew && test -f /home/andrew/music-dashboard/app.env && sudo -n true'
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
git archive HEAD backend/app backend/requirements.txt deploy/dashboard-api.service deploy/activate.sh |
  tar -xf - -C "$stage"
npm --prefix frontend run build -- --outDir "$stage/backend/dist" --emptyOutDir
release=$(remote 'set -e; mkdir -p ~/dashboard-api/releases; mktemp -d ~/dashboard-api/releases/release.XXXXXXXX')
[[ "$release" =~ ^/home/andrew/dashboard-api/releases/release\.[a-zA-Z0-9]+$ ]] || exit 1
COPYFILE_DISABLE=1 tar -C "$stage" -cf - backend/app backend/requirements.txt backend/dist/{assets,index.html,favicon.svg,icons.svg} deploy |
  remote "cd '$release' && tar -xf - && bash deploy/activate.sh"
echo "Deployed $(git rev-parse --short HEAD). Forward with: ssh -N -L 127.0.0.1:8010:127.0.0.1:8000 $host"
