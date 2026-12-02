import { describe, expect, it } from "vitest";
import { opencode } from "./test-opencode.js";
import { APPROVED, decision, refusal } from "./test-support.js";

/** A shell command, as the plugin `setup amp` writes sends it. */
const SHELL = {
  amp: {
    files: [],
    input: { command: "rm -rf build", workdir: "/repo" },
    shell: { command: "rm -rf build", dir: "/repo" },
    thread: "T-7f3a",
    tool: "shell_command",
  },
};

/** The same call to another tool, with `input` as its arguments. */
function callTo(tool: string, input: unknown, files: string[] = []) {
  return { amp: { files, input, thread: "T-7f3a", tool } };
}

/** Runs the Amp hook on `call` and returns the JSON object it printed. */
function amp(
  answers: Parameters<typeof opencode>[0],
  statuses: number[] = [],
  call: unknown = SHELL,
  env: Record<string, string | undefined> = {}
) {
  return opencode(answers, statuses, call, env, "amp");
}

describe("the Amp hook", () => {
  it("lets a command a person approved go ahead", async () => {
    const { answer, code } = await amp([APPROVED]);

    expect(code).toBe(0);
    expect(answer).toEqual({ decision: "allow" });
  });

  it("blocks the call when a person denies", async () => {
    const { answer } = await amp([decision({ status: "denied" })]);

    expect(answer.decision).toBe("deny");
  });

  it("blocks the call when the service cannot be reached", async () => {
    const { answer } = await amp([refusal("internal")], [500]);

    expect(answer.decision).toBe("deny");
  });

  it("prints a no when it has no key, since the plugin reads only an answer", async () => {
    const { answer, code } = await amp([APPROVED], [], SHELL, {
      VARIANTGATE_KEY: undefined,
    });

    expect(code).toBe(0);
    expect(answer.decision).toBe("deny");
  });

  it("asks about the command Amp read, with its folder", async () => {
    const { api } = await amp([APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({
      action: "shell.run",
      details: { cwd: "/repo" },
      summary: "Run the command: rm -rf build",
    });
  });

  it("puts the call in a run named for Amp's thread", async () => {
    const { api } = await amp([APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({ run: "amp:T-7f3a" });
  });

  it("reads Bash's own command when Amp's helper named none", async () => {
    const call = callTo("Bash", { cmd: "git push --force" });

    const { api } = await amp([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      summary: "Run the command: git push --force",
    });
  });

  it.each(["Read", "Grep", "glob", "get_diagnostics", "shell_command_status"])(
    "lets %s, which only looks, go ahead without asking",
    async (tool) => {
      const { answer, api } = await amp([], [], callTo(tool, {}));

      expect(answer).toEqual({ decision: "allow" });
      expect(api.calls).toEqual([]);
    }
  );

  it.each(["search_documents", "update_todo"])(
    "asks about %s, a name another plugin's tool could have",
    async (tool) => {
      const { api } = await amp([APPROVED], [], callTo(tool, {}));

      expect(api.calls[0]?.body).toMatchObject({ action: `tool.${tool}` });
    }
  );

  it.each([
    ["create_file", "file.write"],
    ["edit_file", "file.edit"],
    ["delete_file", "file.delete"],
  ])("asks about %s as %s, naming the file", async (tool, action) => {
    const call = callTo(tool, { path: "/repo/AGENTS.md" });

    const { api } = await amp([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({ action });
    expect(api.calls[0]?.body?.summary).toContain("/repo/AGENTS.md");
  });

  it("lists every file a patch changes, as Amp read them", async () => {
    const files = ["/repo/a.ts", "/repo/.mcp.json"];

    const { api } = await amp([APPROVED], [], callTo("apply_patch", {}, files));

    expect(api.calls[0]?.body).toMatchObject({
      details: { files },
      summary: "Apply a patch to /repo/a.ts, /repo/.mcp.json",
    });
  });

  it("says so when Amp named no file for a patch", async () => {
    const { api } = await amp([APPROVED], [], callTo("apply_patch", {}));

    expect(api.calls[0]?.body).toMatchObject({
      summary: "Apply a patch to (Amp named no file)",
    });
  });

  it("names a local MCP tool by its server", async () => {
    const call = callTo("mcp__my.shop__refund_order", { order: "A1" });

    const { api } = await amp([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      action: "mcp.my%2Eshop.refund_order",
    });
  });

  it.each([
    ["read_web_page", { url: "https://example.com" }, "web.fetch"],
    ["web_search", { query: "refund policy" }, "web.search"],
    ["git_push", { remote: "origin" }, "tool.git_push"],
    ["shell_command_kill", { pid: 4 }, "tool.shell_command_kill"],
  ])("asks about %s as %s", async (tool, input, action) => {
    const { api } = await amp([APPROVED], [], callTo(tool, input));

    expect(api.calls[0]?.body).toMatchObject({ action });
  });

  it("blocks a call it cannot read without asking", async () => {
    const { answer, api } = await amp([], [], { amp: { input: {} } });

    expect(answer.decision).toBe("deny");
    expect(api.calls).toEqual([]);
  });

  it("keeps an argument called cwd apart from the shell's folder", async () => {
    const call = { amp: { ...SHELL.amp, input: { cwd: "/elsewhere" } } };

    const { api } = await amp([APPROVED], [], call);

    expect(api.calls[0]?.body?.details).toMatchObject({
      amp_cwd: "/repo",
      cwd: "/elsewhere",
    });
  });
});
