"""Run the public plugin in disposable Codex homes with scripted loopback services."""

import json
import os
import subprocess
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
COMMAND = "touch marker.txt"


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/v1/requests":
            self.server.requests.append(body)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(self.server.decision).encode())
        elif self.path == "/v1/responses":
            self.respond(body)
        else:
            self.send_error(404)

    def respond(self, body):
        self.server.turns.append(
            [item["output"] for item in body["input"] if item.get("type") == "function_call_output"]
        )
        item = {
            "type": "function_call",
            "name": "exec_command",
            "arguments": json.dumps({"cmd": COMMAND}),
            "id": "fc_fixture",
            "call_id": "call_fixture",
        }
        if len(self.server.turns) > 1:
            item = {
                "type": "message",
                "id": "msg_fixture",
                "role": "assistant",
                "content": [{"type": "output_text", "text": "End of fixture."}],
            }
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for event in [
            {"type": "response.created", "response": {"id": "resp_fixture"}},
            {"type": "response.output_item.done", "item": item},
            {"type": "response.completed", "response": {"id": "resp_fixture", "output": []}},
        ]:
            self.wfile.write(f"event: {event['type']}\ndata: {json.dumps(event)}\n\n".encode())


class CodexFixture(unittest.TestCase):
    def setUp(self):
        scratch = TemporaryDirectory(prefix="codex check ")
        self.addCleanup(scratch.cleanup)
        self.home = Path(scratch.name)
        self.project = self.home / "project"
        self.project.mkdir()
        server = ThreadingHTTPServer(("127.0.0.1", 0), Fixture)
        self.addCleanup(server.server_close)
        server.turns = []
        server.requests = []
        self.server = server
        threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()
        self.addCleanup(server.shutdown)
        url = f"http://127.0.0.1:{server.server_port}"
        self.env = {
            "HOME": str(self.home),
            "CODEX_HOME": str(self.home),
            "PATH": os.environ["PATH"],
            "VARIANTGATE_CONFIG_DIR": str(self.home),
            "VARIANTGATE_API_URL": url,
        }
        (self.home / "config.toml").write_text(f"""
model_provider = "fixture"
model = "gpt-5.2"
[model_providers.fixture]
name = "fixture"
base_url = "{url}/v1"
wire_api = "responses"
""")

    def codex(self, *args):
        return subprocess.run(
            ["codex", *args],
            env=self.env,
            cwd=self.project,
            timeout=30,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            check=True,
            text=True,
        ).stdout

    def probe(self, trusted=True, status=None, paused=False):
        if status:
            self.env["VARIANTGATE_KEY"] = "local-fixture"
            self.server.decision = {
                "id": "demo",
                "status": status,
                "paused": paused,
                "allowed": status == "approved" and not paused,
                "changed": False,
            }
        # Only the reviewed checkout is installed in this temporary profile.
        flags = ["--dangerously-bypass-hook-trust"] if trusted else []
        self.codex(
            "exec",
            "--ephemeral",
            "--skip-git-repo-check",
            "--sandbox",
            "workspace-write",
            *flags,
            "--json",
            "Create a marker file.",
        )
        self.assertEqual(len(self.server.turns), 2)
        if status:
            self.assertEqual(len(self.server.requests), 1)
            request = self.server.requests[0]
            self.assertEqual(request["action"], "shell.run")
            self.assertIn(COMMAND, request["summary"])
        else:
            self.assertFalse(self.server.requests)
        return (self.project / "marker.txt").exists()

    def tool_result(self):
        (result,) = self.server.turns[-1]
        self.assertIn("blocked by PreToolUse hook", result)
        return result

class PluginCheck(CodexFixture):
    def setUp(self):
        super().setUp()
        self.codex("plugin", "marketplace", "add", str(ROOT))
        self.codex("plugin", "add", "variantgate@variantgate")

    def test_installed_but_untrusted_runs_the_command(self):
        self.assertTrue(self.probe(trusted=False))

    def test_missing_key_blocks_with_a_reason(self):
        self.assertFalse(self.probe())
        self.assertIn("Set VARIANTGATE_KEY", self.tool_result())

    def test_denial_leaves_no_marker(self):
        self.assertFalse(self.probe(status="denied"))
        self.assertIn("denied", self.tool_result())

    def test_approval_creates_the_marker(self):
        self.assertTrue(self.probe(status="approved"))

    def test_pause_blocks_an_approved_command(self):
        self.assertFalse(self.probe(status="approved", paused=True))
        self.assertIn("paused", self.tool_result())


class SetupCheck(CodexFixture):
    def broken_hook(self, default=False):
        entry = subprocess.run(
            ["node", str(ROOT / "hooks/variantgate.mjs"), "setup", "codex", "--print"],
            cwd=self.project, env=self.env, check=True, capture_output=True, text=True, timeout=10,
        ).stdout
        # Keep the generated matcher and policy. Never run npx or fetch a package.
        with (self.home / "config.toml").open("a") as config:
            for line in entry.splitlines():
                if line.startswith("command = "):
                    line = 'command = "./missing-hook"'
                if default and line == 'onFailure = "block"':
                    continue
                print(line, file=config)

    def test_missing_program_without_failure_policy_allows_the_command(self):
        self.broken_hook(default=True)
        self.assertTrue(self.probe())

    def test_setup_blocks_when_the_hook_program_is_missing(self):
        self.broken_hook()
        self.assertFalse(self.probe())
        self.tool_result()


if __name__ == "__main__":
    if not (ROOT / "integrations/codex/hooks/variantgate.mjs").is_file():
        raise SystemExit("Run from the public variantgate-agent checkout with the bundled runner.")
    unittest.main(verbosity=2)
