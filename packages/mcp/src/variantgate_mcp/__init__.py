"""Line-delimited MCP for clients that can only start a local command."""

from __future__ import annotations

import argparse
import http.client
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from threading import BoundedSemaphore, Lock
from typing import Any, BinaryIO

Message = dict[str, Any]
METHODS = {"initialize", "ping", "tools/list", "tools/call"}
TOOLS = {"check_approval", "report_outcome", "request_approval", "withdraw_request"}
KEY_ERROR = "Check VARIANTGATE_KEY and its scope in your client settings. Do not act."
UNCERTAIN = "No confirmed reply. Do not act. Check your inbox before retrying."


def _error(identifier: object, code: int, message: str) -> Message:
    return {
        "jsonrpc": "2.0",
        "id": identifier,
        "error": {"code": code, "message": message},
    }


def _post(request: Message, key: str) -> Message:
    headers = {
        "Content-Type": "application/json",
        "User-Agent": "variantgate-mcp/0.2.0",
    }
    if key:
        headers["Authorization"] = f"Bearer {key}"
    # A single direct TLS request. Do not follow redirects or replay a lost response.
    connection = http.client.HTTPSConnection("api.variantgate.com", timeout=40)
    identifier = request["id"]
    try:
        connection.request("POST", "/mcp", json.dumps(request, allow_nan=False).encode(), headers)
        response = connection.getresponse()
        if response.status in (401, 403):
            return _error(identifier, -32001, KEY_ERROR)
        if response.status == 200:
            reply = json.loads(response.read(), parse_constant=_invalid)
            if (
                isinstance(reply, dict)
                and reply.get("jsonrpc") == "2.0"
                and type(reply.get("id")) is type(identifier)
                and reply["id"] == identifier
                and ("result" in reply) != ("error" in reply)
                and isinstance(reply.get("result", reply.get("error")), dict)
            ):
                return reply
    finally:
        connection.close()
    return _error(identifier, -32000, UNCERTAIN)


def _invalid(_: str) -> None:
    raise ValueError("Invalid JSON number")


def forward(line: bytes, key: str, *, discovery: bool = False) -> Message | None:
    try:
        message = json.loads(line.decode(), parse_constant=_invalid)
    except (ValueError, RecursionError):
        return _error(None, -32700, "Invalid JSON")
    if not isinstance(message, dict) or message.get("jsonrpc") != "2.0":
        return _error(None, -32600, "Expected one JSON-RPC request")
    method = message.get("method")
    if not isinstance(method, str):
        return _error(None, -32600, "Expected a method")
    if "id" not in message:
        return None
    identifier = message["id"]
    if not isinstance(identifier, str) and not (
        type(identifier) is int and abs(identifier) < 2**53
    ):
        return _error(None, -32600, "Invalid request ID")
    if method not in METHODS:
        return _error(identifier, -32601, "Unknown method")
    if discovery and method == "tools/list":
        key = ""
    elif not re.fullmatch("gl_[a-f0-9]{64}", key):
        return _error(identifier, -32001, KEY_ERROR)
    request = {k: message[k] for k in ("id", "jsonrpc", "method", "params") if k in message}
    try:
        return _post(request, key)
    except (OSError, http.client.HTTPException, ValueError, RecursionError):
        return _error(identifier, -32000, UNCERTAIN)


def serve(source: BinaryIO, output: BinaryIO, key: str) -> None:
    # Let a second call pass a waiting check_approval, with bounded pending work.
    slots = BoundedSemaphore(8)
    writing = Lock()

    def answer(line: bytes) -> None:
        try:
            reply = forward(line, key)
            if reply is not None:
                with writing:
                    output.write(json.dumps(reply).encode() + b"\n")
                    output.flush()
        finally:
            slots.release()

    with ThreadPoolExecutor(max_workers=8) as pool:
        for line in source:
            slots.acquire()
            pool.submit(answer, line)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--inbox", action="store_true", help="Try one real greeting approval")
    modes.add_argument("--check", action="store_true", help="List public tools without a key")
    args = parser.parse_args()
    if args.inbox:
        from .trial import run

        return run(forward)
    if args.check:
        result = forward(b'{"jsonrpc":"2.0","id":1,"method":"tools/list"}', "", discovery=True)
        tools = (result or {}).get("result", {}).get("tools")
        if (
            isinstance(tools, list)
            and {
                item["name"]
                for item in tools
                if isinstance(item, dict) and isinstance(item.get("name"), str)
            }
            >= TOOLS
        ):
            print(*sorted(TOOLS), sep="\n")
            print("Public tools available. No key tested and no approval requested.")
            print("To try a decision, replace --check with --inbox in your terminal command.")
            return 0
        print("Could not verify the four public tools.", file=sys.stderr)
        return 1
    serve(
        sys.stdin.buffer,
        sys.stdout.buffer,
        os.environ.get("VARIANTGATE_KEY", "").strip(),
    )
    return 0
