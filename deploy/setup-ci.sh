#!/usr/bin/env bash
# Set up a production environment and rotate a dedicated deployment key. Never prints it.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
export PATH="/opt/homebrew/bin:$PATH"
command -v gh >/dev/null || { echo 'Install GitHub CLI with brew install gh.' >&2; exit 1; }
gh auth status --hostname github.com >/dev/null 2>&1 || { echo 'Run gh auth login first.' >&2; exit 1; }
repo=$(git remote get-url origin | sed -E 's|^https://github.com/||;s|^git@github.com:||;s|\.git$||')
[[ $repo =~ ^[a-zA-Z0-9-]+/music-dashboard$ ]] || { echo 'Check the origin remote.' >&2; exit 1; }
[[ $(gh api "repos/$repo" --jq '.permissions.admin and (.default_branch == "main")') == true ]] || {
  echo 'Expected repository admin and default branch main.' >&2; exit 1;
}
echo "Enable automatic publication from $repo main on playlists-vps."
echo "This will replace the dedicated music_ci key if you previously ran setup."
read -r -p 'Type the owner/repo shown above to confirm: ' answer
[[ "$answer" == "$repo" ]] || exit 1

host=playlists-vps
remote() { ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 "$host" "$@"; }
# Read the host key over the existing verified SSH connection, not an untrusted network scan.
info=$(remote 'set -eu; sudo -n true; sudo -n systemctl is-active --quiet music-public.service
  set -- $SSH_CONNECTION; echo "$3 $4"; cut -d" " -f1,2 /etc/ssh/ssh_host_ed25519_key.pub')
read -r ip port <<< "$(head -1 <<< "$info")"
pin=$(tail -1 <<< "$info")
[[ $ip =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ && $port =~ ^[0-9]{1,5}$ ]]
[[ $pin =~ ^ssh-ed25519\ [a-zA-Z0-9+/=]+$ ]]
envname=music-production
base="repos/$repo/environments/$envname"
# Create a new environment only. Do not overwrite an existing protection policy.
if ! gh api "$base" --silent 2>/dev/null; then
  printf '%s' '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' |
    gh api -X PUT "$base" --input - --silent
fi
[[ $(gh api "$base" --jq '.deployment_branch_policy.custom_branch_policies') == true ]] || {
  echo 'Require selected branches in music-production before continuing.' >&2; exit 1;
}
rules() { gh api --paginate "$base/deployment-branch-policies" --jq '.branch_policies[] | [.type,.name] | join(":")'; }
existing=$(rules)
if [[ -z $existing ]]; then
  gh api -X POST "$base/deployment-branch-policies" -f name=main -f type=branch --silent
fi
[[ $(rules) == branch:main ]] || { echo 'Require only branch main in music-production.' >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
ssh-keygen -q -t ed25519 -N '' -C music-dashboard-ci -f "$tmp/key"
cp deploy/ci/{install.sh,receive.py} "$tmp/"
COPYFILE_DISABLE=1 tar -C "$tmp" -cf - install.sh receive.py key.pub |
  remote 'set -e; work=$(mktemp -d); trap '\''rm -rf "$work"'\'' EXIT; cd "$work"; tar -xf -; bash install.sh'
# Verify the pinned key and forced command before sending anything to GitHub.
printf 'music-production %s\n' "$pin" > "$tmp/hosts"
ssh -T -F /dev/null -p "$port" -i "$tmp/key" -o IdentitiesOnly=yes -o BatchMode=yes \
    -o ConnectTimeout=10 -o StrictHostKeyChecking=yes -o HostKeyAlias=music-production \
    -o UserKnownHostsFile="$tmp/hosts" music_ci@"$ip" </dev/null | grep -qx 'Music receiver ready'
secret() { gh secret set "$1" --repo "$repo" --env "$envname"; }
printf '%s' "$ip" | secret MUSIC_HOST
printf '%s' "$port" | secret MUSIC_PORT
printf '%s' "$pin" | secret MUSIC_HOST_KEY
secret MUSIC_DEPLOY_KEY < "$tmp/key"
echo "Ready. The next push to main will run https://github.com/$repo/actions"
