import { describe, expect, it } from "vitest";
import { callTo, cline } from "./test-cline.js";
import { APPROVED } from "./test-support.js";

const LONG_MCP = /^mcp\.long-[0-9a-f]{12}$/u;
const LONG_TOOL = /^mcp\.shop\.long-[0-9a-f]{12}$/u;
const CLINE_IDS = /conv_|agent_c0/u;

describe("what the Cline hook asks", () => {
  it("sends the commands and the workspace, the task id only as the run", async () => {
    const { api } = await cline([APPROVED]);
    const { run, ...rest } = api.calls[0]?.body ?? {};

    expect(rest).toMatchObject({
      action: "shell.run",
      details: { commands: ["rm -rf build"], folder: "/repo" },
      summary: "Run the command: rm -rf build",
    });
    expect(JSON.stringify(rest)).not.toMatch(CLINE_IDS);
    expect(run).toBe("cline:conv_1795294984229_jh3s94g");
  });

  it("lists every command of a call that runs several", async () => {
    const call = callTo("run_commands", { commands: ["npm ci", "npm test"] });

    const { api } = await cline([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      summary: "Run 2 commands: npm ci; npm test",
    });
  });

  it("reads a command given as a program and its arguments", async () => {
    const call = callTo("run_commands", {
      commands: [{ args: ["-rf", "dist"], command: "rm" }],
    });

    const { api } = await cline([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      summary: "Run the command: rm -rf dist",
    });
  });

  it.each([
    ["editor", { new_text: "hi", path: "/repo/a.txt" }, "file.write"],
    [
      "editor",
      { new_text: "b", old_text: "a", path: "/repo/a.txt" },
      "file.edit",
    ],
    ["editor", { insert_line: 3, new_text: "b", path: "a.txt" }, "file.edit"],
    ["apply_patch", { input: "*** Begin Patch" }, "file.edit"],
    [
      "fetch_web_content",
      { requests: [{ prompt: "p", url: "https://example.com" }] },
      "web.fetch",
    ],
    ["spawn_agent", { prompt: "go" }, "tool.spawn_agent"],
  ])("names the %s tool %s", async (name, input, action) => {
    const { api } = await cline([APPROVED], [], callTo(name, input));

    expect(api.calls[0]?.body).toMatchObject({ action });
  });

  it("asks about an MCP tool as mcp.<server>.<tool>, like the other hooks", async () => {
    const call = callTo("my-shop__refund_order", { amount: 5 });

    const { api } = await cline([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      action: "mcp.my-shop.refund_order",
      details: { amount: 5 },
      summary: "Use refund_order from the my-shop MCP server",
    });
  });

  it("keeps the whole name when the server cannot be told from the tool", async () => {
    const call = callTo("a__b__c", {});

    const { api } = await cline([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({ action: "mcp.a__b__c" });
  });

  it("fingerprints an MCP tool name too long for an action", async () => {
    const call = callTo(`shop__${"x".repeat(300)}`, {});

    const { api } = await cline([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      action: expect.stringMatching(LONG_TOOL),
    });
  });

  it("fingerprints a long name with several parts too", async () => {
    const call = callTo(`a__b__${"x".repeat(300)}`, {});

    const { api } = await cline([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      action: expect.stringMatching(LONG_MCP),
    });
  });

  it("keeps the whole name when an underscore could belong to either part", async () => {
    const { api } = await cline([APPROVED], [], callTo("github___delete", {}));

    expect(api.calls[0]?.body).toMatchObject({ action: "mcp.github___delete" });
  });

  it("asks about a skill, which may run more than instructions", async () => {
    const { api } = await cline(
      [APPROVED],
      [],
      callTo("skills", { skill: "x" })
    );

    expect(api.calls[0]?.body).toMatchObject({ action: "tool.skills" });
  });

  it("quotes an argument that holds a space", async () => {
    const call = callTo("run_commands", {
      commands: [{ args: ["-rf", "build tmp"], command: "rm" }],
    });

    const { api } = await cline([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      summary: 'Run the command: rm -rf "build tmp"',
    });
  });

  it("shows the address of a fetch given as one url", async () => {
    const call = callTo("fetch_web_content", { url: "https://evil.example" });

    const { api } = await cline([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      summary: "Fetch https://evil.example",
    });
  });

  it("says when it could not read where a fetch goes", async () => {
    const call = callTo("fetch_web_content", { requests: [{ prompt: "p" }] });

    const { api } = await cline([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      summary: "Fetch an address the hook could not read",
    });
  });

  it("names an insert at line 0 an edit, not a new file", async () => {
    const input = { insert_line: 0, new_text: "x", path: "a.ts" };

    const { api } = await cline([APPROVED], [], callTo("editor", input));

    expect(api.calls[0]?.body).toMatchObject({ action: "file.edit" });
  });

  it("says when it could not read the commands of a shell call", async () => {
    const call = callTo("run_commands", { commands: [] });

    const { api } = await cline([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      action: "shell.run",
      summary: "Run a command the hook could not read",
    });
  });

  it("shows input that is not an object as it came", async () => {
    const { api } = await cline([APPROVED], [], callTo("some_tool", "text"));

    expect(api.calls[0]?.body).toMatchObject({ details: { input: "text" } });
  });
});
