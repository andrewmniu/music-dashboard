#!/usr/bin/python3 -I
"""Installed once by the operator. No shell, pip, service definitions or SQL from CI."""
import fcntl
import grp
import http.client
import io
import json
import os
from pathlib import Path
import pwd
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time

ROOT = Path("/opt/music-dashboard")
UNIT = "music-public.service"
MAX_BYTES = 32 * 1024 * 1024
# Only application files are installed. Compare requirements with the approved venv's input.
ALLOWED = re.compile(
    r"backend/(?:app/(?:[a-zA-Z0-9_]+/)*[a-zA-Z0-9_]+\.py|requirements\.txt|"
    r"dist/(?:index\.html|favicon\.svg|icons\.svg|assets/[A-Za-z0-9_][A-Za-z0-9._-]*))"
)
REQUIRED = {"backend/app/main.py", "backend/app/public.py", "backend/dist/index.html",
            "backend/requirements.txt"}


def unpack(stream, release):
    # Never use extractall on SSH input. Create plain files in a new private directory.
    seen = set()
    total = 0
    with tarfile.open(fileobj=stream, mode="r|") as archive:
        for item in archive:
            name = item.name
            if not item.isfile() or name in seen or not ALLOWED.fullmatch(name):
                raise ValueError("Unexpected path or file type")
            total += item.size
            if item.size < 0 or total > MAX_BYTES or len(seen) >= 1000:
                raise ValueError("Release too large")
            dest = release / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(item) as src, dest.open("xb") as out:
                shutil.copyfileobj(src, out)
            seen.add(name)
    if not REQUIRED <= seen or not any(n.endswith(".js") for n in seen):
        raise ValueError("Incomplete release")


def switch(root, release):
    link = root / f"next.{os.getpid()}"
    link.symlink_to(release)
    os.replace(link, root / "current")


def restart():
    subprocess.run(["/usr/bin/systemctl", "restart", UNIT], check=True, timeout=60)


def probe(port, expected):
    def get(path):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=8)
        try:
            conn.request("GET", path)
            resp = conn.getresponse()
            if resp.status != 200:
                raise RuntimeError(f"{path}: HTTP {resp.status}")
            return resp.read(1024 * 1024)
        finally:
            conn.close()

    for _ in range(30):
        try:
            if json.loads(get("/api/health")).get("status") == "ok":
                break
        except (OSError, http.client.HTTPException, ValueError, RuntimeError):
            pass
        time.sleep(1)
    else:
        raise RuntimeError("Health check failed")
    if get("/artists") != expected:
        raise RuntimeError("Frontend does not match the release")
    for endpoint in ("/api/history/bounds", "/api/artists/top?limit=1"):
        if not isinstance(json.loads(get(endpoint)), dict):
            raise RuntimeError("Unexpected API response")


def activate(root, old, new, port):
    switch(root, new)
    try:
        restart()
        probe(port, (new / "backend/dist/index.html").read_bytes())
    except BaseException:
        switch(root, old)
        restart()
        probe(port, (old / "backend/dist/index.html").read_bytes())
        print("Previous release verified.", file=sys.stderr)
        raise


def require_same_dependencies(old, new):
    req = Path("backend/requirements.txt")
    if (old / req).read_bytes() != (new / req).read_bytes():
        raise RuntimeError("Dependencies changed. Run the manual public deploy first.")


def deploy(stream):
    revision = stream.readline(42)
    if not revision:
        print("Music receiver ready")
        return
    if not re.fullmatch(rb"[0-9a-f]{40}\n", revision):
        raise ValueError("Expected a commit SHA followed by a release archive")
    data = stream.read(MAX_BYTES + 1)
    if not data or len(data) > MAX_BYTES:
        raise ValueError("Invalid archive size")
    # Use the same lock as the Mac publisher, not a second competing release queue.
    lock = Path(pwd.getpwnam("andrew").pw_dir) / ".music-public.lock"
    with os.fdopen(os.open(lock, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        old = (ROOT / "current").resolve(strict=True)
        if old.parent != ROOT or not (ROOT / ".managed").is_file():
            raise RuntimeError("Expected the existing managed installation")
        unit = Path("/etc/systemd/system", UNIT).read_text()
        port = re.search(r"--host 127\.0\.0\.1 --port ([0-9]+)\b", unit)
        if not port or "User=music_web\n" not in unit or "Environment=PUBLIC_DASHBOARD=true\n" not in unit:
            raise RuntimeError("Review the public service configuration")
        new = Path(tempfile.mkdtemp(dir=ROOT, prefix="ci-"))
        try:
            unpack(io.BytesIO(data), new)
            require_same_dependencies(old, new)
            # Keep the manual release's venv, not a chain of links through all CI releases.
            venv = (old / "venv").resolve(strict=True)
            if venv.parent.parent != ROOT or venv.name != "venv":
                raise RuntimeError("Unexpected virtual environment")
            (new / "venv").symlink_to(venv)
            (new / "revision").write_bytes(revision)
            gid = grp.getgrnam("music_web").gr_gid
            for entry in [new, *new.rglob("*")]:
                if not entry.is_symlink():
                    os.chown(entry, 0, gid)
                    entry.chmod(0o750 if entry.is_dir() else 0o640)
            # A vanished runner must not interrupt a release switch or its rollback.
            signal.alarm(0)
            signal.signal(signal.SIGHUP, signal.SIG_IGN)
            signal.signal(signal.SIGPIPE, signal.SIG_IGN)
            activate(ROOT, old, new, int(port[1]))
        except BaseException:
            if (ROOT / "current").resolve() != new:
                shutil.rmtree(new)
            raise
        print("Deployed and verified", revision.decode().strip())
        # Keep the last good CI release and all manual venv anchors.
        for path in ROOT.glob("ci-*"):
            if path not in (old, new) and not path.is_symlink() and (path / "revision").is_file():
                shutil.rmtree(path, ignore_errors=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"] and os.geteuid() != 0:
        with tempfile.TemporaryDirectory() as temp:
            unpack(sys.stdin.buffer, Path(temp))
        sys.exit(0)
    if len(sys.argv) != 1 or os.geteuid() != 0:
        sys.exit("Use the installed SSH receiver")
    os.chdir("/")
    os.umask(0o022)
    os.environ.clear()
    os.environ["PATH"] = "/usr/sbin:/usr/bin:/sbin:/bin"
    signal.alarm(75)
    try:
        deploy(sys.stdin.buffer)
    except Exception as exc:
        sys.exit(f"Deploy failed: {exc}")
