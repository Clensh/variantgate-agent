import { describe, expect, it } from "vitest";
import { requestFor } from "./hook-request.js";

const UNNAMED_ACTION = /^mcp\.unnamed-[0-9a-f]{12}\.issue_refund$/u;
const LONG_SERVER_ACTION = /^mcp\.long-[0-9a-f]{12}\.read$/u;
const LONG_DROP_ACTION = /^mcp\.long-[0-9a-f]{12}\.drop$/u;
const LONG_TOOL_ACTION = /^mcp\.shop\.long-[0-9a-f]{12}$/u;

const MCP = {
  hook_event_name: "beforeMCPExecution",
  mcp_server_name: "shop",
  mcp_server_url: "https://shop.example.com/mcp",
  tool_input: '{"order":"A-17","amount":40}',
  tool_name: "issue_refund",
};

describe("requestFor a Cursor call", () => {
  it("escapes MCP names, so two servers never share an action", () => {
    const call = { ...MCP, mcp_server_name: "shop.admin", tool_name: "x*" };

    expect(requestFor(call, "cursor").action).toBe("mcp.shop%2Eadmin.x%2A");
  });

  it("tells unnamed MCP servers apart without sending their address", () => {
    const one = { ...MCP, mcp_server_name: undefined };
    const other = { ...one, mcp_server_url: "https://other.example.com/mcp" };

    const { action } = requestFor(one, "cursor");
    expect(action).toMatch(UNNAMED_ACTION);
    expect(requestFor(other, "cursor").action).not.toBe(action);
    expect(JSON.stringify(requestFor(one, "cursor"))).not.toContain("shop");
  });

  it("keeps two tools of a long-named server apart", () => {
    const server = `npx -y pg postgresql://admin:pw@db/${"x".repeat(300)}`;
    const read = { ...MCP, mcp_server_name: server, tool_name: "read" };
    const drop = { ...read, tool_name: "drop" };

    const { action } = requestFor(read, "cursor");
    expect(action).toMatch(LONG_SERVER_ACTION);
    expect(requestFor(drop, "cursor").action).not.toBe(action);
  });

  it("fingerprints a tool name too long for an action", () => {
    const call = { ...MCP, tool_name: "t".repeat(250) };

    expect(requestFor(call, "cursor").action).toMatch(LONG_TOOL_ACTION);
  });

  it("takes MCP arguments that come as an object", () => {
    const call = { ...MCP, tool_input: { order: "A-17" } };

    expect(requestFor(call, "cursor").details).toEqual({ order: "A-17" });
  });

  it("shows MCP arguments that are not JSON as they came", () => {
    const call = { ...MCP, tool_input: "not json" };

    expect(requestFor(call, "cursor").details).toEqual({
      arguments: "not json",
    });
  });

  it("reads another event, such as preToolUse, as a tool call", () => {
    const call = {
      hook_event_name: "preToolUse",
      tool_input: { command: "ls" },
      tool_name: "Shell",
    };

    expect(requestFor(call, "cursor")).toMatchObject({ action: "shell.run" });
  });
});

it("keeps a long name with many escaped characters out of the cut", () => {
  const call = { ...MCP, mcp_server_name: "名".repeat(60), tool_name: "drop" };

  expect(requestFor(call, "cursor").action).toMatch(LONG_DROP_ACTION);
});
