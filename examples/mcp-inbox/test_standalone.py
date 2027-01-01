"""Check packaging without downloading the release or contacting a workspace."""

import hashlib
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import build_check
import desktop
import inbox
import standalone

FIXTURE = b"stand-in for the original download"


class Standalone(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.bundle = self.root / "variantgate.mcpb"
        self.bundle.write_bytes(FIXTURE)
        self.output = self.root / "check.pyz"
        digest = patch.object(desktop, "DIGEST", hashlib.sha256(FIXTURE).hexdigest())
        digest.start()
        self.addCleanup(digest.stop)

    def test_build_rejects_an_unknown_bundle_before_creating_a_file(self):
        self.bundle.write_bytes(b"other")
        with self.assertRaises(inbox.RefusedError):
            build_check.build(self.bundle, self.output)
        self.assertFalse(self.output.exists())

    def test_build_never_overwrites_an_existing_release(self):
        self.output.write_bytes(b"existing")
        with self.assertRaises(FileExistsError):
            build_check.build(self.bundle, self.output)
        self.assertEqual(self.output.read_bytes(), b"existing")

    def test_build_includes_only_reviewed_files(self):
        build_check.build(self.bundle, self.output)
        with zipfile.ZipFile(self.output) as archive:
            self.assertEqual(
                archive.namelist(), ["__main__.py", "desktop.py", "inbox.py", "variantgate.mcpb"]
            )
            self.assertEqual(archive.read("variantgate.mcpb"), FIXTURE)

    def test_rebuild_is_byte_identical(self):
        other = self.root / "second.pyz"
        build_check.build(self.bundle, self.output)
        build_check.build(self.bundle, other)
        self.assertEqual(self.output.read_bytes(), other.read_bytes())

    def test_embedded_file_is_rechecked_before_starting_node(self):
        with zipfile.ZipFile(self.output, "w") as archive:
            archive.writestr("variantgate.mcpb", b"changed")
        with patch("subprocess.run") as node, self.assertRaises(inbox.RefusedError):
            standalone.run(self.output, None, True)
        node.assert_not_called()

    def test_explicit_download_does_not_fall_back_to_the_embedded_copy(self):
        build_check.build(self.bundle, self.output)
        self.bundle.write_bytes(b"changed")
        with self.assertRaises(inbox.RefusedError):
            standalone.run(self.output, self.bundle, False)

    def test_live_trial_uses_a_distinct_inbox_label(self):
        build_check.build(self.bundle, self.output)
        with patch("desktop.trial", return_value=1) as trial:
            self.assertEqual(standalone.run(self.output, None, True), 1)
        self.assertEqual(trial.call_args.kwargs["agent"], "desktop-check")
        self.assertIn("from=desktop-check", trial.call_args.kwargs["login"])
