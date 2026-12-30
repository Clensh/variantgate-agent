import io
import json
import unittest
from threading import Event
from unittest.mock import patch

import variantgate_mcp as bridge

KEY = "gl_" + "a" * 64
CALL = b'{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"check_approval"}}'
RESULT = {
    "jsonrpc": "2.0",
    "id": 1,
    "result": {"structuredContent": {"allowed": False}},
}


class BridgeTests(unittest.TestCase):
    def setUp(self):
        connection = patch("http.client.HTTPSConnection")
        self.addCleanup(connection.stop)
        self.tls = connection.start()
        self.client = self.tls.return_value
        self.response = self.client.getresponse.return_value
        self.response.status = 200
        self.response.read.return_value = json.dumps(RESULT).encode()

    def test_denial_reaches_the_client_unchanged(self):
        assert bridge.forward(CALL, KEY) == RESULT
        self.tls.assert_called_once_with("api.variantgate.com", timeout=40)
        method, path, body, headers = self.client.request.call_args.args
        assert (method, path) == ("POST", "/mcp")
        assert json.loads(body) == json.loads(CALL)
        assert headers["Authorization"] == f"Bearer {KEY}"

    def test_notifications_never_invoke_a_tool(self):
        assert bridge.forward(b'{"jsonrpc":"2.0","method":"tools/call"}', KEY) is None
        self.tls.assert_not_called()

    def test_invalid_requests_never_leave_the_process(self):
        for line in (
            b"{",
            b"[]",
            b"{}",
            b"\xff",
            CALL.replace(b"1", b"true"),
            CALL.replace(b"1", b"null"),
            CALL.replace(b"1", b"NaN"),
            CALL.replace(b"tools/call", b"other"),
        ):
            with self.subTest(line=line):
                assert "error" in bridge.forward(line, KEY)
        self.tls.assert_not_called()

    def test_missing_or_malformed_key_stops_calls(self):
        for key in ("", KEY[:-1], KEY + "\n"):
            assert bridge.forward(CALL, key)["error"]["code"] == -32001
        self.tls.assert_not_called()

    def test_redirect_is_never_followed(self):
        self.response.status = 307
        assert "error" in bridge.forward(CALL, KEY)
        self.client.request.assert_called_once()
        self.response.read.assert_not_called()

    def test_credentials_are_omitted_from_errors(self):
        self.response.status = 401
        self.response.read.return_value = KEY.encode()
        reply = bridge.forward(CALL, KEY)
        assert reply["error"]["code"] == -32001
        assert KEY not in str(reply)

    def test_lost_reply_is_never_retried(self):
        self.client.getresponse.side_effect = TimeoutError(KEY)
        reply = bridge.forward(CALL, KEY)
        assert KEY not in str(reply)
        assert "Do not act" in reply["error"]["message"]
        self.client.request.assert_called_once()
        self.client.close.assert_called_once()

    def test_mismatched_or_ambiguous_replies_are_refused(self):
        for wrong in (True, None, 2, "1", 1.0):
            self.response.read.return_value = json.dumps(dict(RESULT, id=wrong)).encode()
            assert "error" in bridge.forward(CALL, KEY)
        for bad in (dict(RESULT, error={}), dict(RESULT, result=None), {}, []):
            self.response.read.return_value = json.dumps(bad).encode()
            assert "error" in bridge.forward(CALL, KEY)

    def test_waiting_call_does_not_block_ping(self):
        ready = Event()
        output = io.BytesIO()
        ping = b'{"jsonrpc":"2.0","method":"ping","id":"p"}'

        def send(request, key):
            if request["method"] == "ping":
                ready.set()
                return {"jsonrpc": "2.0", "id": "p", "result": {}}
            return RESULT if ready.wait(1) else None

        with patch.object(bridge, "_post", send):
            bridge.serve(io.BytesIO(CALL + b"\n" + ping), output, KEY)
        assert {json.loads(line)["id"] for line in output.getvalue().splitlines()} == {1, "p"}

    def test_check_never_sends_a_key(self):
        tools = [{"name": name} for name in bridge.TOOLS]
        self.response.read.return_value = json.dumps(dict(RESULT, result={"tools": tools})).encode()
        with (
            patch("sys.argv", ["vg", "--check"]),
            patch("sys.stdout", io.StringIO()),
            patch.dict("os.environ", VARIANTGATE_KEY=KEY),
        ):
            assert bridge.main() == 0
        _, _, body, headers = self.client.request.call_args.args
        assert json.loads(body)["method"] == "tools/list"
        assert "Authorization" not in headers

    def test_check_fails_on_incomplete_catalog(self):
        with patch("sys.argv", ["vg", "--check"]), patch("sys.stderr", io.StringIO()):
            assert bridge.main() == 1
