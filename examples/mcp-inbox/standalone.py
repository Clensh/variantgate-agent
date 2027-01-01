"""Check the included VariantGate desktop extension without installing it."""

import argparse
import sys
import zipfile
from pathlib import Path

import desktop
import inbox

LOGIN = (
    "https://variantgate.com/login?from=desktop-check&start=guest"
    "&utm_source=mcpb&utm_medium=zipapp&utm_campaign=desktop_check"
)


def run(archive, bundle, live):
    if bundle is not None:
        return check(bundle, live)
    with zipfile.ZipFile(archive) as source:
        return check(zipfile.Path(source, "variantgate.mcpb"), live)


def check(bundle, live):
    return desktop.trial(bundle, live, agent="desktop-check", login=LOGIN)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("bundle", type=Path, nargs="?", help="check a separate .mcpb instead")
    parser.add_argument("--inbox", action="store_true", help="send one real request")
    args = parser.parse_args()
    try:
        return run(sys.argv[0], args.bundle, args.inbox)
    except inbox.RefusedError as error:
        print(error, file=sys.stderr)
    except (*inbox.ERRORS, zipfile.BadZipFile):
        print("Check the download, Node installation and inbox before retrying.", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
