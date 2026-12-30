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
