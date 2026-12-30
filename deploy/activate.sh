#!/usr/bin/env bash
# Run in a fresh release directory on the VPS. Keep the previous release for rollback.
set -euo pipefail
root=/home/andrew/dashboard-api
unit=dashboard-api.service
target=/etc/systemd/system/$unit
[[ "$(id -un)" = andrew && "$PWD" = "$root"/releases/release.* && -f "$HOME/music-dashboard/app.env" ]]
exec 9>"$root/.deploy.lock"
flock -n 9 || { echo 'Deployment already running.' >&2; exit 1; }
[[ ! -e "$root/current" || -L "$root/current" ]]
previous=$(readlink "$root/current" || true)
sed 's|/dashboard-api$|/dashboard-api/current/backend|;s|/dashboard-api/venv/|/dashboard-api/current/venv/|' deploy/"$unit" > "$unit"
# Refuse to replace a customized service or silently inherit overrides.
[[ -z $(systemctl show -p DropInPaths --value "$unit") ]] || exit 1
if [[ -f $target ]]; then
  cmp -s "$target" deploy/"$unit" || cmp -s "$target" "$unit" || {
    echo 'Unrecognized existing unit; review it before deploying.' >&2; exit 1;
  }
  cp "$target" previous.service
elif [[ $(systemctl show -p LoadState --value "$unit") != not-found ]]; then
  echo 'Existing unit is managed elsewhere.' >&2; exit 1
fi
python3 -m venv venv
venv/bin/python -m pip install --disable-pip-version-check -r backend/requirements.txt
switch_to() {
  ln -s "$1" "$PWD/next"
  mv -Tf "$PWD/next" "$root/current"
}
rollback() {
  trap - ERR
  echo 'Activation failed; restoring previous dashboard.' >&2
  sudo -n systemctl stop "$unit" || true
  if [[ -n $previous ]]; then switch_to "$previous"; else rm -f "$root/current"; fi
  if [[ -f previous.service ]]; then
    sudo -n install -m 644 previous.service "$target"
    sudo -n systemctl daemon-reload
    sudo -n systemctl restart "$unit"
  else
    sudo -n rm -f "$target"
    sudo -n systemctl daemon-reload
  fi
  exit 1
}
switch_to "$PWD"
trap rollback ERR
sudo -n install -m 644 "$unit" "$target"
sudo -n systemctl daemon-reload
sudo -n systemctl restart "$unit"
check() { curl --max-time 15 -fsS "http://127.0.0.1:8000/$1"; }
for i in {1..20}; do
  if check api/health >/dev/null 2>&1; then break; fi
  sleep 1
done
check api/health >/dev/null
check api/history/bounds >/dev/null
check 'api/artists/top?limit=1' >/dev/null
check artists | cmp - backend/dist/index.html
if [[ ! -f previous.service ]]; then sudo -n systemctl enable "$unit"; fi
trap - ERR
echo 'Private dashboard and database checks passed.'
