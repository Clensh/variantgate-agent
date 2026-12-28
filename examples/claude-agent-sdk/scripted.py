"""One scripted turn in place of the CLI. No model or subprocess."""

import asyncio
import json

from claude_agent_sdk import Transport


class ScriptedTurn(Transport):
    def __init__(self):
        self.incoming = asyncio.Queue()
        self.replies = asyncio.Queue()
        self.ready = False

    async def connect(self):
        self.ready = True

    def is_ready(self):
        return self.ready

    async def close(self):
        self.ready = False
        await self.incoming.put(None)

    async def end_input(self):
        pass

    async def read_messages(self):
        while (message := await self.incoming.get()) is not None:
            yield message

    async def write(self, data):
        message = json.loads(data)
        if message["type"] == "control_request":
            if message["request"]["subtype"] != "initialize":
                raise ValueError("Unexpected SDK request")
            await self.incoming.put(
                {
                    "type": "control_response",
                    "response": {
                        "subtype": "success",
                        "request_id": message["request_id"],
                        "response": {},
                    },
                }
            )
        elif message["type"] == "control_response":
            await self.replies.put(message["response"])

    async def request(self, subtype, **fields):
        await self.incoming.put(
            {
                "type": "control_request",
                "request_id": subtype,
                "request": {"subtype": subtype, **fields},
            }
        )
        reply = await asyncio.wait_for(self.replies.get(), timeout=240)
        if reply["request_id"] != subtype or reply["subtype"] != "success":
            raise RuntimeError("SDK request failed")
        return reply["response"]

    async def preview(self, proposed):
        answer = await self.request(
            "can_use_tool",
            tool_name="mcp__shop__preview_refund",
            input=proposed,
            tool_use_id="sample-1",
        )
        if answer.get("behavior") != "allow":
            return "Stopped"
        # Like a CLI, dispatch only the input returned by the permission callback.
        await self.mcp(
            "initialize",
            {
                "protocolVersion": "2025-11-25",
                "capabilities": {},
                "clientInfo": {"name": "preview", "version": "1"},
            },
            1,
        )
        await self.mcp("notifications/initialized", {})
        result = await self.mcp(
            "tools/call",
            {
                "name": "preview_refund",
                "arguments": answer["updatedInput"],
            },
            2,
        )
        if result.get("isError"):
            raise RuntimeError("Preview failed")
        return result["content"][0]["text"]

    async def mcp(self, method, params, number=None):
        message = {"jsonrpc": "2.0", "method": method, "params": params}
        if number is not None:
            message["id"] = number
        response = await self.request("mcp_message", server_name="shop", message=message)
        if "result" not in response["mcp_response"]:
            raise RuntimeError("MCP request failed")
        return response["mcp_response"]["result"]
