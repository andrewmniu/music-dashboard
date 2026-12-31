#!/usr/bin/env bash
# Called by public.sh on Ubuntu, as the existing deploy user with sudo -n.
set -Eeuo pipefail
umask 022
domain=${1:?Missing hostname}
[[ $domain =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.duckdns\.org$ ]] || exit 2
root=/opt/music-dashboard
unit=music-public.service
target=/etc/systemd/system/$unit
config=/etc/caddy/Caddyfile
db=listening_history
die() { echo "$*" >&2; exit 1; }
[[ $(id -un) == andrew ]] || die "Unexpected SSH user"
sudo -n true
exec 9>"$HOME/.music-public.lock"
flock -n 9 || die "A public deployment is in progress."
[[ ! -e "$root" || -f "$root/.managed" ]] || die "Unmanaged $root"
if [[ -f $target ]]; then
  sudo -n cmp -s deploy/public.service "$target" || die "Unexpected $unit; refusing to replace it."
elif [[ $(systemctl show "$unit" -p LoadState --value) != not-found ]]; then
  die "Existing $unit is managed elsewhere."
fi
[[ -z $(systemctl show "$unit" -p DropInPaths --value) ]] || die "Unexpected service override"
sed "s/^DASHBOARD_HOST /$domain /" deploy/Caddyfile > site
if [[ -e $config ]]; then
  sudo -n cmp -s site "$config" || die "Existing Caddyfile differs; not overwriting it."
elif systemctl is-active --quiet caddy || [[ -n $(ss -H -ltn '( sport = :80 or sport = :443 )') ]]; then
  die 'Web ports in use; not replacing an existing site.'
fi
if [[ ! -e $target && -n $(ss -H -ltn 'sport = :8011') ]]; then die 'Port 8011 is busy.'; fi
[[ -z $(ss -H -ltn 'sport = :5432' | awk '$4 !~ /^(127\.0\.0\.1|\[::1\]):5432$/') ]] ||
  die "Postgres is listening beyond loopback. Review before proceeding."
ip=$(awk '{print $3}' <<< "$SSH_CONNECTION")
[[ $(getent ahostsv4 "$domain" | awk '{print $1}' | sort -u) == "$ip" ]] || die 'VPS DNS check failed.'
sql() { sudo -n -u postgres psql -X -v ON_ERROR_STOP=1 -d "$db" "$@"; }
cd /tmp
sql -Atc 'SELECT 1' >/dev/null
cd - >/dev/null
if [[ ! -e $root ]]; then
  ! getent passwd music_web >/dev/null || die 'Existing music_web user; refusing to reuse.'
  [[ $(sql -Atc "SELECT count(*) FROM pg_roles WHERE rolname='music_web'") = 0 ]] || die 'Existing music_web database role.'
  sudo -n install -d -m 755 "$root"
  sudo -n touch "$root/.managed"
fi
if ! getent passwd music_web >/dev/null; then
  sudo -n useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin music_web
fi
[[ $(id -Gn music_web) == music_web && $(id -u music_web) != 0 ]] || die 'Unexpected music_web groups.'
# Use the Postgres Unix socket as music_web. No password, pipeline .env, or home access.
sql -1 < deploy/reader.sql
sudo -n -u music_web psql -X -d "$db" -v ON_ERROR_STOP=1 -Atc \
  "SELECT current_user, current_setting('transaction_read_only')" | grep -qx 'music_web|on'
if ! command -v caddy >/dev/null; then
  [[ ! -e $config ]] || die 'Unexpected Caddy configuration without an installed binary.'
  sudo -n apt-get update -q
  sudo -n env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-remove caddy
fi
caddy validate --config "$PWD/site" --adapter caddyfile
# Only adopt the package default immediately after our own first installation.
# Reserve our configuration before starting the app, so a retry recognizes it.
if [[ ! -e $root/caddy-ready ]]; then
  sudo -n systemctl stop caddy
  sudo -n install -m 644 site "$config"
  sudo -n touch "$root/caddy-ready"
fi
new=$(sudo -n mktemp -d "$root/release.XXXXXXXX")
sudo -n chown "$(id -un)" "$new"
cp -R backend "$new/"
python3 -m venv "$new/venv"
"$new/venv/bin/python" -m pip install --disable-pip-version-check -q -r "$new/backend/requirements.txt"
sudo -n chown -R root:music_web "$new"
sudo -n chmod -R u=rwX,g=rX,o= "$new"
old=$(readlink "$root/current" || true)
switch() {
  sudo -n ln -s "$1" "$root/next.$$"
  sudo -n mv -Tf "$root/next.$$" "$root/current"
}
rollback() {
  trap - EXIT
  echo 'Publication failed; restoring previous dashboard service if available.' >&2
  if [[ -n $old ]]; then
    switch "$old"
    sudo -n systemctl restart "$unit"
  else
    sudo -n systemctl disable --now "$unit" || true
    sudo -n rm -f "$root/current"
    if [[ -f $config ]] && sudo -n cmp -s site "$config"; then
      sudo -n systemctl disable --now caddy
    fi
  fi
  exit 1
}
trap rollback EXIT
sudo -n install -m 644 deploy/public.service "$target"
sudo -n systemctl daemon-reload
switch "$new"
sudo -n systemctl restart "$unit"
check() { curl --noproxy '*' --max-time 15 -fsS "http://127.0.0.1:8011/$1"; }
for i in {1..25}; do
  if check api/health >/dev/null 2>&1; then break; fi
  sleep 1
done
systemctl is-active --quiet "$unit"
check api/health >/dev/null
check api/history/bounds >/dev/null
check 'api/artists/top?limit=1' >/dev/null
check 'api/history?per_page=1' >/dev/null
check artists | cmp - backend/dist/index.html
[[ $(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:8011/openapi.json) == 404 ]]
echo "Loopback release and database checks passed."
sudo -n cmp -s site "$config"
if sudo -n ufw status | grep -q '^Status: active'; then
  sudo -n ufw allow 80/tcp
  sudo -n ufw allow 443/tcp
fi
sudo -n systemctl enable "$unit" caddy
sudo -n systemctl reload-or-restart caddy
echo 'Waiting for trusted HTTPS (allow about two minutes)...'
for i in {1..40}; do
  if curl --noproxy '*' --resolve "$domain:443:127.0.0.1" --max-time 5 -fsS \
        "https://$domain/api/health" 2>/dev/null | grep -q '"ok"'; then
    trap - EXIT
    echo "VPS HTTPS check passed for $domain"
    exit 0
  fi
  sleep 3
done
die 'HTTPS failed. Check DNS and Hetzner inbound TCP 80/443; inspect sudo journalctl -u caddy.'
