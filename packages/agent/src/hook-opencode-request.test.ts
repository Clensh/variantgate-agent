import { describe, expect, it } from "vitest";
import { serverOf } from "./hook-opencode.js";
import { callTo, opencode } from "./test-opencode.js";
import { APPROVED } from "./test-support.js";

const LONG_TOOL = /^tool\.long-[0-9a-f]{12}$/u;

async function asked(tool: string, args: unknown, servers?: unknown) {
  const { api } = await opencode([APPROVED], [], callTo(tool, args, servers));
  return api.calls[0]?.body;
}

describe("what the OpenCode hook asks", () => {
  it("sends the command with the project folder", async () => {
    const { api } = await opencode([APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({
      action: "shell.run",
      details: { command: "rm -rf build", folder: "/repo" },
      summary: "Run the command: rm -rf build",
    });
  });

  it("never sends the list of MCP servers", async () => {
    const { api } = await opencode([APPROVED]);

    expect(JSON.stringify(api.calls[0]?.body)).not.toContain("github");
  });

  it("asks about a write with the file's path", async () => {
    expect(
      await asked("write", { content: "x", filePath: "a.ts" })
    ).toMatchObject({
      action: "file.write",
      summary: "Write or create the file a.ts",
    });
  });

  it.each(["edit", "multiedit", "patch", "apply_patch"])(
    "asks about %s as a file edit",
    async (tool) => {
      expect(await asked(tool, { filePath: "a.ts" })).toMatchObject({
        action: "file.edit",
      });
    }
  );

  it("asks about a fetch with its address", async () => {
    expect(
      await asked("webfetch", { url: "https://evil.example" })
    ).toMatchObject({
      action: "web.fetch",
      summary: "Fetch https://evil.example",
    });
  });

  it("asks about a web search with its query", async () => {
    expect(await asked("websearch", { query: "acme ceo" })).toMatchObject({
      action: "web.search",
      summary: "Search the web for: acme ceo",
    });
  });

  it.each(["bash", "webfetch", "websearch"])(
    "says when it could not read what %s would do",
    async (tool) => {
      expect((await asked(tool, {}))?.summary).toContain("could not read");
    }
  );

  it("never takes an inherited property name for a file tool", async () => {
    expect(await asked("constructor", {}, [])).toMatchObject({
      action: "tool.constructor",
    });
  });

  it("names an MCP tool by the server OpenCode is configured with", async () => {
    expect(await asked("my_shop_refund_order", {})).toMatchObject({
      action: "mcp.my%2Eshop.refund_order",
      summary: "Use refund_order from the my.shop MCP server",
    });
  });

  it("asks under the whole name when two servers' names fit", async () => {
    expect(
      await asked("aws_admin_list", {}, ["aws", "aws_admin"])
    ).toMatchObject({ action: "mcp.aws_admin_list" });
  });

  it("asks under the whole name when an MCP server could make a built-in's name", async () => {
    expect(await asked("apply_patch", {}, ["apply"])).toMatchObject({
      action: "mcp.apply_patch",
    });
  });

  it("cleans a server's name one UTF-16 unit at a time, as OpenCode does", () => {
    expect(serverOf("shop___refund", ["shop\u{1F6D2}"])).toEqual([
      "shop\u{1F6D2}",
      "refund",
    ]);
  });

  it("asks about a skill, which may bring more than instructions", async () => {
    expect(await asked("skill", { name: "x" })).toMatchObject({
      action: "tool.skill",
    });
  });

  it("names a tool no server owns as a tool of its own", async () => {
    expect(await asked("deploy_site", {}, [])).toMatchObject({
      action: "tool.deploy_site",
    });
  });

  it("fingerprints a tool name too long for an action", async () => {
    const body = await asked("x".repeat(300), {});

    expect(body?.action).toMatch(LONG_TOOL);
  });

  it("ignores server names that are not text", async () => {
    expect(await asked("shop_x", {}, [7, "", "shop"])).toMatchObject({
      action: "mcp.shop.x",
    });
  });

  it("keeps the tool's own folder argument beside OpenCode's", async () => {
    expect(await asked("bash", { command: "ls", folder: "/x" })).toMatchObject({
      details: { folder: "/x", opencode_folder: "/repo" },
    });
  });
});
