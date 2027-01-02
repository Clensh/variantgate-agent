"""Exercise the actual Python archive without installed packages or credentials."""

import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import build_trial
import trial


class Trial(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.app = self.root / "trial.pyz"
        build_trial.build(self.app)

    def invoke(self, *args):
        return subprocess.run(
            [sys.executable, "-IS", self.app, *args],
            cwd=self.root,
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )

    def test_build_reproduces_the_same_bytes(self):
        other = self.root / "other.pyz"
        build_trial.build(other)
        self.assertEqual(self.app.read_bytes(), other.read_bytes())

    def test_build_refuses_to_replace_an_existing_file(self):
        with self.assertRaises(FileExistsError):
            build_trial.build(self.app)

    def test_archive_contains_only_the_sdk_and_review_files(self):
        with zipfile.ZipFile(self.app) as archive:
            names = {f"variantgate/{module}.py" for module in build_trial.MODULES}
            names.update({"LICENSE", "__main__.py", "draft.py", "inventory.py"})
            self.assertCountEqual(archive.namelist(), names)

    def test_offline_demo_saves_only_the_explicitly_approved_draft(self):
        result = self.invoke()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            result.stdout.splitlines()[-6:-1],
            [
                "denied | blocked",
                "expired | blocked",
                "paused | blocked",
                "edited | changed",
                "approved | saved",
            ],
        )

    def test_local_files_are_parsed_in_order_without_execution_or_argument_values(self):
        one = self.root / "one.py"
        two = self.root / "two.py"
        one.write_text('raise RuntimeError()\n@require_approval("private")\ndef save(): pass')
        two.write_text('ask = human_as_tool("private")')
        result = self.invoke(one, two)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("File 1\nLine 2: def save", result.stdout)
        self.assertIn("File 2\nLine 1: human_as_tool", result.stdout)
        self.assertNotIn("private", result.stdout + result.stderr)

    def test_invalid_source_is_not_quoted_and_other_files_still_get_checked(self):
        bad = self.root / "private.py"
        bad.write_text("invalid private syntax")
        result = self.invoke(bad, build_trial.HERE / "draft.py")
        self.assertEqual(result.returncode, 2)
        self.assertIn("def save_draft", result.stdout)
        self.assertNotIn("private", result.stdout + result.stderr)

    def test_large_files_are_refused(self):
        source = self.root / "large.py"
        source.write_bytes(b" " * 1_048_577)
        self.assertEqual(self.invoke(source).returncode, 2)

    def test_directories_are_refused(self):
        self.assertEqual(self.invoke(self.root).returncode, 2)

    def test_inbox_never_accepts_a_source_file(self):
        result = self.invoke("--inbox", build_trial.HERE / "draft.py")
        self.assertEqual(result.returncode, 2)
        self.assertIn("Use --inbox alone", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_missing_key_cannot_use_an_environment_credential(self):
        with patch("getpass.getpass", return_value=""), patch("builtins.print") as output:
            self.assertEqual(trial.main(["--inbox"]), 2)
            self.assertIn("decorator_bundle", str(output.call_args_list))
            output.assert_called_with("Drafts in memory:", 0)
