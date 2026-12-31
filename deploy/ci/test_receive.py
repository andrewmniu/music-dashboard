import io
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import receive


def bundle(names):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as archive:
        for name in names:
            item = tarfile.TarInfo(name)
            if name.endswith("link.py"):
                item.type = tarfile.SYMTYPE
                item.linkname = "/etc/passwd"
            item.size = 0 if item.issym() else 2
            archive.addfile(item, io.BytesIO(b"ok"))
    buf.seek(0)
    return buf


class ReceiverTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.old = self.root / "release.12345678"
        self.new = self.root / "ci-12345678"
        self.files = sorted(receive.REQUIRED) + ["backend/dist/assets/app-test.js"]
        for release in (self.old, self.new):
            receive.unpack(bundle(self.files), release)
        (self.root / "current").symlink_to(self.old)

    def test_confined(self):
        for i, name in enumerate(["../outside", "/etc/passwd", "backend/app/link.py",
                                  "backend/app/../.env", "backend/.env", "deploy/publish.sh",
                                  "backend/dist/assets/.env", "backend/app/main.py"]):
            with self.subTest(name=name), self.assertRaises(ValueError):
                receive.unpack(bundle(self.files + [name]), self.root / str(i))
        self.assertFalse((self.root / "outside").exists())
        with self.assertRaises(ValueError):
            receive.unpack(bundle([]), self.root / "empty")

    def test_dependency_change_fails_before_switch(self):
        receive.require_same_dependencies(self.old, self.new)
        (self.new / "backend/requirements.txt").write_text("other")
        with self.assertRaisesRegex(RuntimeError, "Dependencies"):
            receive.require_same_dependencies(self.old, self.new)
        self.assertEqual((self.root / "current").resolve(), self.old)

    def test_activate_and_restore(self):
        with patch.object(receive, "restart") as restart, patch.object(receive, "probe") as probe:
            receive.activate(self.root, self.old, self.new, 1234)
            self.assertEqual((self.root / "current").resolve(), self.new)
            restart.assert_called_once()
            # Second deploy fails its database check. Verify the prior release is probed again.
            probe.side_effect = [RuntimeError("database unavailable"), None]
            with self.assertRaisesRegex(RuntimeError, "database unavailable"):
                receive.activate(self.root, self.new, self.old, 1234)
            self.assertEqual((self.root / "current").resolve(), self.new)
            self.assertEqual(probe.call_count, 3)
            self.assertEqual(restart.call_count, 3)

    def test_invalid_input(self):
        for data in (b"not-a-commit\n", b"a" * 40 + b"\n"):
            with self.assertRaises(ValueError):
                receive.deploy(io.BytesIO(data))
