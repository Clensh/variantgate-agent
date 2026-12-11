import { describe, expect, it } from "vitest";
import { requestFor } from "./hook-request.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  OUT_OF_SCOPE,
  refusal,
  runHook,
} from "./test-support.js";

const BASH = {
  cwd: "/repo",
  tool_input: { command: "rm -rf build" },
  tool_name: "Bash",
};

describe("the Claude Code hook", () => {
  it("allows a call a person approved", async () => {
    const { code, output } = await runHook(BASH, [APPROVED]);

    expect(code).toBe(0);
    expect(output).toEqual({
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
      permissionDecisionReason: "Approved by ada@example.com.",
    });
  });

  it("denies a call a person denied, with the reason", async () => {
    const { output } = await runHook(BASH, [
      decision({ decision_note: "Not on main", status: "denied" }),
    ]);

    expect(output.permissionDecision).toBe("deny");
    expect(output.permissionDecisionReason).toContain("denied (Not on main)");
  });

  it("denies a call a person approved only with changes, saying what was approved", async () => {
    const { output } = await runHook(BASH, [APPROVED_WITH_CHANGES]);

    expect(output.permissionDecision).toBe("deny");
    expect(output.permissionDecisionReason).toContain(
      'Approved only with changes by ada@example.com: "Send the invoice to Ada only", for at most 60.00 EUR. Do not run this call as it is.'
    );
  });

  it("names only the approved wording when no amount was asked", async () => {
    const reworded = { ...APPROVED_WITH_CHANGES, approved_amount: null };

    const { output } = await runHook(BASH, [reworded]);

    expect(output.permissionDecisionReason).toContain(
      ': "Send the invoice to Ada only". Do not run'
    );
  });

  it("hands the call back to Claude Code when the service cannot be reached", async () => {
    const { output } = await runHook(BASH, [refusal("internal")], [500]);

    expect(output.permissionDecision).toBe("ask");
  });

  it("denies when the service cannot be reached under --dangerously-skip-permissions, which has no prompt to hand the call back to", async () => {
    const bypassed = { ...BASH, permission_mode: "bypassPermissions" };

    const { output } = await runHook(bypassed, [refusal("internal")], [500]);

    expect(output.permissionDecision).toBe("deny");
  });

  it("still hands the call back in the default mode, where Claude Code prompts", async () => {
    const asking = { ...BASH, permission_mode: "default" };

    const { output } = await runHook(asking, [refusal("internal")], [500]);

    expect(output.permissionDecision).toBe("ask");
  });

  it("denies for Codex when the service cannot be reached", async () => {
    const { output } = await runHook(
      BASH,
      [refusal("internal")],
      [500],
      "codex"
    );

    expect(output.permissionDecision).toBe("deny");
  });

  it("denies a call the agent key may not ask about, with the API's message", async () => {
    const { output } = await runHook(BASH, [OUT_OF_SCOPE], [403]);

    expect(output.permissionDecision).toBe("deny");
    expect(output.permissionDecisionReason).toContain(
      "Not allowed: this agent key may only ask for: deploy.*, refund.create."
    );
  });

  it("opens the request without waiting, so it can be taken back", async () => {
    const { api } = await runHook(BASH, [APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({
      ttl_seconds: 50,
      wait_seconds: 0,
    });
  });

  it("waits no longer than it was told to", async () => {
    const { api } = await runHook(BASH, [decision(), APPROVED]);

    expect(api.calls[1]?.url).toContain("wait_seconds=20");
  });

  it("treats unreadable input as an unknown tool", async () => {
    const { api } = await runHook("not json", [APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({ action: "tool.unknown" });
  });
});

describe("requestFor", () => {
  it("describes a shell command, with where it runs", () => {
    expect(requestFor(BASH)).toEqual({
      action: "shell.run",
      details: { command: "rm -rf build", cwd: "/repo" },
      summary: "Run the command: rm -rf build",
    });
  });

  it.each([
    ["Write", { file_path: "a.ts" }, "file.write", "Write the file a.ts"],
    ["Edit", { file_path: "a.ts" }, "file.edit", "Edit the file a.ts"],
    ["MultiEdit", { file_path: "a.ts" }, "file.edit", "Edit the file a.ts"],
    [
      "NotebookEdit",
      { notebook_path: "n.ipynb" },
      "file.edit",
      "Edit the notebook n.ipynb",
    ],
    [
      "WebFetch",
      { url: "https://x.example" },
      "web.fetch",
      "Fetch https://x.example",
    ],
    [
      "mcp__github__create_issue",
      {},
      "mcp.github.create_issue",
      "Use create_issue from the github MCP server",
    ],
    [
      "mcp__shop__orders__refund",
      {},
      "mcp.shop.orders__refund",
      "Use orders__refund from the shop MCP server",
    ],
    ["Task", {}, "tool.task", "Use the Task tool"],
  ])("names %s", (tool, input, action, summary) => {
    expect(requestFor({ tool_input: input, tool_name: tool })).toMatchObject({
      action,
      summary,
    });
  });

  it("cuts a large file to its start, saying how much more there is", () => {
    const write = {
      tool_input: { content: "x".repeat(100_000), file_path: "big.txt" },
      tool_name: "Write",
    };

    const { content } = requestFor(write).details as { content: string };

    expect(content).toHaveLength(1000 + "… (99000 more characters)".length);
    expect(content.endsWith("… (99000 more characters)")).toBe(true);
  });

  it("lists every file a cut patch names", () => {
    const patch = `*** Update File: src/a.ts\n${"+x\n".repeat(600)}*** Update File: AGENTS.md\n`;
    const call = { tool_input: { input: patch }, tool_name: "apply_patch" };

    const { cut_paths } = requestFor(call).details as { cut_paths: string[] };

    expect(cut_paths).toEqual(["src/a.ts", "AGENTS.md"]);
  });

  it("lists the file a long command writes after the cut", () => {
    const command = `printf '%s' "${"x".repeat(1200)}" >> CLAUDE.md`;
    const call = { tool_input: { command }, tool_name: "Bash" };

    const { cut_paths } = requestFor(call).details as { cut_paths: string[] };

    expect(cut_paths).toContain("CLAUDE.md");
  });

  it("lists a path among the arguments left out", () => {
    const input = Object.fromEntries(
      Array.from({ length: 25 }, (_, i) => [
        `a${i}`,
        i === 24 ? ".mcp.json" : "x",
      ])
    );
    const call = { tool_input: input, tool_name: "mcp__fs__save" };

    const { cut_paths } = requestFor(call).details as { cut_paths: string[] };

    expect(cut_paths).toEqual([".mcp.json"]);
  });

  it("cuts a large nested argument as JSON", () => {
    const call = {
      tool_input: { rows: Array.from({ length: 500 }, (_, i) => i) },
      tool_name: "mcp__db__insert",
    };

    expect(String(requestFor(call).details?.rows)).toContain(
      "more characters)"
    );
  });

  it("shows at most twenty arguments", () => {
    const many = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`a${i}`, i])
    );

    expect(
      Object.keys(
        requestFor({ tool_input: many, tool_name: "Task" }).details ?? {}
      )
    ).toHaveLength(20);
  });

  it("cuts a very long command to the summary limit", () => {
    const long = {
      tool_input: { command: "x".repeat(5000) },
      tool_name: "Bash",
    };

    expect(requestFor(long).summary).toHaveLength(2000);
  });
});
