# Private dashboard deployment

From a clean checkout on the Mac with frontend dependencies installed, run
`bash deploy/private.sh`. This uses the existing trusted SSH alias `playlists-vps`,
the dashboard's existing VPS environment file, Ubuntu with python3-venv, and
noninteractive sudo for systemd. It does not push Git history, change Postgres,
upload credentials, or open firewall ports. It refuses an unknown systemd unit.
Each release has its own venv; failed activation attempts restore the previous
service and release. Old releases are kept under ~/dashboard-api/releases.

The API has **no authentication**. Keep it on loopback. To view it, leave
`ssh -N -L 127.0.0.1:8010:127.0.0.1:8000 playlists-vps` running and open
http://127.0.0.1:8010. This is separate from the Postgres tunnel on 5433.

## Public dashboard (no login, same VPS)

Run `bash deploy/public.sh` from the checkout on the Mac. To just test, build and
package locally with no SSH, use `bash deploy/public.sh --check`. This publishes
**all plays and their timestamps** from the current working tree, including
uncommitted frontend changes. No commit or push is made. Review the changes first.
The private script above does not update the public service.

- Requires the existing trusted SSH alias `playlists-vps`, direct IPv4, noninteractive sudo
  as andrew, the existing local listening database with peer authentication, Python
  venv support and Ubuntu's Caddy package. On the Mac use the project's installed
  frontend dependencies and backend venv. No database tunnel or Vite server needed.
- At the prompt, sign in at https://www.duckdns.org/ and create a subdomain.
  Set its IPv4 to the VPS IP displayed **instead of your Mac's IP**. Don't add IPv6.
  Enter the full hostname, not the URL or your Duck DNS token. Wait for DNS and
  retry if necessary. A Hetzner cloud firewall, if attached, must allow inbound
  TCP 80 and 443; keep your existing SSH rule. Never open Postgres or Uvicorn.
- The installer adds the music_web system user and Postgres reader, checks for
  unexpected write privileges, installs Caddy if absent and creates a separate
  systemd service for public traffic. The public site serves stored album artwork
  only; missing covers may be blank. No Spotify credentials or pipeline environment
  file are passed to this process. The API is rate limited per address in one
  process, not protected against distributed scraping.
- This expects a dedicated web host. It refuses to replace a different Caddyfile
  or unit. When UFW is active it adds TCP 80 and 443 only. Check any existing
  rules and external firewall separately. The same command redeploys to the same name.
- A failed service/HTTPS activation attempts to switch back to the previous public
  release (or stop the first release). Packages, role grants, firewall rules and
  release directories may remain. The final external Mac checks do not roll back a
  healthy VPS. Confirm the printed URL from a phone on cellular data.
- To take this dedicated public site offline: `ssh playlists-vps 'sudo systemctl disable --now music-public.service caddy'`.
  To diagnose failures: `ssh playlists-vps 'sudo journalctl -u music-public.service -u caddy -n 40 --no-pager'`.
  Review logs privately; don't paste credentials or listening data.

## GitHub Actions: automatic app releases

Prerequisite: the **public** installation above works on `playlists-vps`. This
workflow does not install a new VPS, migrate a DB or reconfigure the private API.

1. On the Mac, check `git remote -v`, `gh auth status` and `ssh playlists-vps true`.
   If needed run `brew install gh` and `gh auth login` (GitHub.com). The GitHub
   account needs repository admin permission. The Ubuntu host must accept SSH
   from a hosted runner as well as from the Mac. Don't disable your firewall or
   give GitHub your regular SSH key if this fails.
2. From the repo run `bash deploy/setup-ci.sh` **before** pushing the workflow.
   Confirm the printed owner/repository. It uses your existing verified SSH
   connection to install the fixed receiver and a restricted account, creates
   the GitHub environment `music-production` for branch `main` only, and uploads
   the dedicated private key, host key, address and port as environment secrets.
   It does not push or restart the dashboard. The generated private key lives
   temporarily on your Mac, never in this checkout or the uploaded installer.
   Re-run setup to rotate the key or update the receiver after reviewing it.
   If interrupted during rotation, run setup again before publishing.
3. Commit the workflow, CI files, public deployment scripts, public backend,
   and the UI you intend to publish. Inspect staged paths and existing unpushed
   commits before pushing: this is a public repo. Never add .env, state or keys.
   Check the Dashboard workflow under Actions after the push.

PRs targeting main run the build and tests without production secrets. A push
(including a merged PR) to main, or **Run workflow** on main, deploys the built
artifact only after checks pass. A newer main tip supersedes an older pending run.
The deployment job has no checkout, pins the host key, and uses a separate SSH
account restricted to the installed receiver. Keep main protected: anyone who
can modify the production code or workflow on main can publish application code
with the dashboard's data access. Never deploy an untrusted branch or PR.

The receiver validates the bundle and reuses the approved Python venv. If
`backend/requirements.txt` changes, perform the normal manual public deployment
from the reviewed checkout and then rerun Dashboard on main. Changes to the DB
grants, service, Caddy, or the receiver itself are NOT applied by Actions.
The release switch uses the existing manual deploy lock. A restart or local
health, HTML or DB check failure switches back to the previous release and
attempts to verify it. A brief restart interruption is possible. This check
does not verify external DNS, TLS or firewall changes.

- Local CI simulation (requires installed dependencies):
  `python3 -m unittest discover -s deploy/ci` and
  `bash deploy/public.sh --package /tmp/dashboard-test.tar` (use a fresh filename).
- To undo a bad but healthy release: revert its Git commit and push the revert to main.
- To suspend automatic deploys: disable Dashboard in Actions, and to revoke SSH
  immediately run `ssh playlists-vps 'sudo rm -f /var/lib/music-ci/.ssh/authorized_keys'`.
  This leaves the dashboard and ingestion jobs running. Remove the four MUSIC_*
  secrets from the music-production environment if decommissioning.
