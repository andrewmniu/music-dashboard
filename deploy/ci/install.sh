#!/usr/bin/env bash
# One-time installation from the trusted Mac via playlists-vps, never from an Actions job.
set -euo pipefail
[[ $(id -un) == andrew ]]
sudo -n true
sudo -n test -f /opt/music-dashboard/.managed
sudo -n test -f /opt/music-dashboard/current/backend/requirements.txt
sudo -n systemctl is-active --quiet music-public.service
exec 9>"$HOME/.music-public.lock"
flock -n 9 || { echo "Deployment in progress" >&2; exit 1; }
home=/var/lib/music-ci
cmd=/usr/local/sbin/music-receive
policy=/etc/sudoers.d/music-ci
[[ $(wc -l < key.pub) -eq 1 && $(cat key.pub) =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+\ music-dashboard-ci$ ]]
ssh-keygen -lf key.pub >/dev/null
if [[ ! -f $home/.managed ]]; then
  if getent passwd music_ci >/dev/null || [[ -e $cmd || -e $policy || -e $home ]]; then
    echo 'Unexpected existing deployment account or files; refusing to replace them.' >&2
    exit 1
  fi
  sudo -n install -d -o root -g root -m 755 "$home"
  sudo -n touch "$home/.managed"
fi
if ! getent passwd music_ci >/dev/null; then
  sudo -n useradd --system --user-group --no-create-home --home-dir "$home" --shell /bin/sh music_ci
fi
[[ $(id -Gn music_ci) == music_ci && $(id -u music_ci) != 0 ]]
[[ $(getent passwd music_ci | cut -d: -f6-) == "$home:/bin/sh" ]]
# No input to a shell: only a fixed receiver, and no PTY, port, agent or X11 forwarding.
printf 'restrict,command="sudo -n %s" %s\n' "$cmd" "$(cat key.pub)" > authorized_keys
printf 'music_ci ALL=(root) NOPASSWD: %s ""\n' "$cmd" > sudoers
sudo -n visudo -cf "$PWD/sudoers"
sudo -n install -o root -g root -m 755 receive.py "$cmd"
sudo -n install -o root -g root -m 440 sudoers "$policy"
sudo -n install -o root -g root -m 755 -d "$home/.ssh"
sudo -n install -o root -g root -m 644 authorized_keys "$home/.ssh/authorized_keys"
