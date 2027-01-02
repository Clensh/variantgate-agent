"""Build the migration trial from a clean checkout, with no package downloads."""

import argparse
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MODULES = [
    "__init__",
    "__main__",
    "_address",
    "_demo",
    "_diff_demo",
    "_ed25519",
    "_http",
    "_version",
    "cancel_window",
    "canonical",
    "cli",
    "client",
    "errors",
    "guard",
    "mandate",
    "on_behalf",
    "plans",
    "preview",
    "receipts",
    "run_links",
    "runs",
    "source_limits",
    "sources",
    "types",
    "webhooks",
]


def build(output):
    sdk = ROOT / "packages/python/src/variantgate"
    license_file = ROOT / "integrations/public-repo/LICENSE"
    files = {
        "__main__.py": HERE / "trial.py",
        "inventory.py": HERE / "inventory.py",
        "draft.py": HERE / "draft.py",
        "LICENSE": license_file if license_file.exists() else ROOT / "LICENSE",
    }
    for module in MODULES:
        files[f"variantgate/{module}.py"] = sdk / f"{module}.py"
    with zipfile.ZipFile(output, "x") as archive:
        for name, path in files.items():
            entry = zipfile.ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    build(parser.parse_args().output)
