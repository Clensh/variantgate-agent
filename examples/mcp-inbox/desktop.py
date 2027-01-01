"""Check the v0.1.0 desktop download offline, or ask through its stdio bridge."""

import argparse
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from functools import partial
from pathlib import Path
from uuid import uuid4

import inbox

DIGEST = "18ef1263c7dbc9aff4de91b44bfbf083df6fb42730c049126104a2f6ae2fb92f"
LOGIN = (
    "https://variantgate.com/login?from=desktop-trial&start=guest"
    "&utm_source=mcpb&utm_medium=terminal&utm_campaign=desktop_trial"
)


def verified_bytes(bundle):
    with bundle.open("rb") as stream:
        data = stream.read(1_048_577)
    if hashlib.sha256(data).hexdigest() != DIGEST:
        raise inbox.RefusedError("Expected the original v0.1.0 bundle. Nothing launched.")
    return data


def unpack(bundle, directory):
    with zipfile.ZipFile(io.BytesIO(verified_bytes(bundle))) as archive:
        for name in ("main.mjs", "bridge.mjs"):
            (directory / name).write_bytes(archive.read("server/" + name))


def exchange(node, directory, method, params, key=None):
    call_id = str(uuid4())
    message = {"jsonrpc": "2.0", "id": call_id, "method": method, "params": params}
    # Start clean even if the caller normally has a workspace key or Node preload.
    env = {k: os.environ[k] for k in ("SystemRoot", "WINDIR") if k in os.environ}
    if key:
        env["VARIANTGATE_KEY"] = key
    try:
        result = subprocess.run(
            [node, str(directory / "main.mjs")],
            input=(json.dumps(message) + "\n").encode(),
            capture_output=True,
            timeout=45,
            env=env,
            check=False,
        )
    except subprocess.TimeoutExpired:
        raise inbox.RefusedError("Bridge timed out. Check the inbox before retrying.") from None
    if result.returncode:
        raise inbox.RefusedError("Bridge stopped. Check the inbox before retrying.")
    reply = json.loads(result.stdout)
    if reply.get("jsonrpc") != "2.0" or reply.get("id") != call_id:
        raise inbox.RefusedError("Unexpected bridge reply.")
    return reply


def send(exchange_call, method, params, key):
    reply = exchange_call(method, params, key)
    if "error" in reply:
        raise inbox.RefusedError("Bridge error. Check the key, scope and inbox before retrying.")
    return reply["result"]


def trial(bundle, live, *, agent="desktop-trial", login=LOGIN):
    with tempfile.TemporaryDirectory() as folder:
        directory = Path(folder)
        unpack(bundle, directory)
        node = shutil.which("node")
        if not node:
            raise inbox.RefusedError("Install Node.js 20 or newer to start the bridge.")
        bridge = partial(exchange, node, directory)
        reply = bridge("tools/list", {})
        if "result" in reply or reply.get("error", {}).get("code") != -32001:
            raise inbox.RefusedError("Expected a missing-key refusal. Stopping.")
        print("v0.1.0 matched. The bridge refused a call without a key. No request sent.")
        if not live:
            print("Add --inbox to try one real decision.")
            return 0
        call = partial(inbox.tool, transport=partial(send, bridge))
        return inbox.greet(inbox.prompt(login), agent=agent, call=call)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--inbox", action="store_true", help="send one real request")
    args = parser.parse_args()
    try:
        return trial(args.bundle, args.inbox)
    except inbox.ERRORS as error:
        print(
            str(error)
            if isinstance(error, inbox.RefusedError)
            else "Check the file, Node installation and inbox before retrying.",
            file=sys.stderr,
        )
        return 2


if __name__ == "__main__":
    sys.exit(main())
