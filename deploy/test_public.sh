#!/usr/bin/env bash
# Simulate the Mac deployment with no network, SSH, sudo or VPS.
set -euo pipefail
cd "$(dirname "$0")/.."
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export sandbox
export PATH="$sandbox:$PATH"
cat > "$sandbox/ssh" <<'MOCK'
#!/bin/bash
set -eu
case "$*" in
  *SSH_CONNECTION*) echo '192.0.2.10' ;;
  *mktemp*) echo '/tmp/music-release.abc12345' ;;
  *publish.sh*)
    [[ "$*" = *'listening-room.duckdns.org'* ]] || exit 5
    mkdir "$sandbox/release"
    tar -xf - -C "$sandbox/release"
    cd "$sandbox/release"
    test -s backend/app/public.py
    test -s backend/dist/index.html
    test -s deploy/public.service
    test ! -e backend/.env
    test ! -e backend/venv
    test ! -e .git
    bash -n deploy/publish.sh
    ;;
  *) exit 15 ;;
esac
MOCK
cat > "$sandbox/python3" <<'MOCK'
#!/bin/bash
if [[ "${2:-}" == *.duckdns.org ]]; then
  cat >/dev/null
  [[ "$2" == listening-room.duckdns.org && "$3" == 192.0.2.10 ]]
else
  exec /usr/bin/python3 "$@"
fi
MOCK
cat > "$sandbox/curl" <<'MOCK'
#!/bin/bash
if [[ "$*" == *'/artists'* ]]; then
  cat "$sandbox/release/backend/dist/index.html"
elif [[ "$*" != *'/api/history/'* ]]; then
  exit 5
fi
MOCK
chmod +x "$sandbox"/{ssh,python3,curl}
# Run a copy with mock commands first on PATH, even when Homebrew has Python.
sed 's|^export PATH=.*|export PATH="$sandbox:$PATH:/opt/homebrew/bin"|' deploy/public.sh > "$sandbox/launcher"
sed -i.bak 's|^cd ".*dirname.*|cd "$PWD"|' "$sandbox/launcher" 2>/dev/null || sed -i '' 's|^cd ".*dirname.*|cd "$PWD"|' "$sandbox/launcher"
if echo 'other.duckdns.org' | bash "$sandbox/launcher" >/dev/null 2>&1; then exit 1; fi
[[ ! -e "$sandbox/release" ]]
if echo 'foo;exit' | bash "$sandbox/launcher" >/dev/null 2>&1; then exit 1; fi
[[ ! -e "$sandbox/release" ]]
echo 'listening-room.duckdns.org' | bash "$sandbox/launcher" | grep -qx 'Live: https://listening-room.duckdns.org'
echo 'Mock SSH, DNS mismatch, invalid hostname, archive transfer and final URL checks passed.'
