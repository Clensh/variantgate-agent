"""Build the standalone desktop check from the original release and reviewed files."""

import argparse
import zipfile
from pathlib import Path

import desktop

HERE = Path(__file__).parent


def entry(name):
    # Fixed timestamps, permissions and stored bytes for reproducible releases.
    info = zipfile.ZipInfo(name)
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    return info


def build(bundle, output):
    data = desktop.verified_bytes(bundle)
    with zipfile.ZipFile(output, "x") as archive:
        archive.writestr(entry("__main__.py"), (HERE / "standalone.py").read_bytes())
        for name in ("desktop.py", "inbox.py"):
            archive.writestr(entry(name), (HERE / name).read_bytes())
        archive.writestr(entry("variantgate.mcpb"), data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(args.bundle, args.output)
