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

/** A shell command, as goose 1.63.0 sends it to a PreToolUse hook. */
const SHELL = {
  event: "PreToolUse",
  matcher_context: "shell",
  session_id: "20261211_1",
  tool_call_id: "call_1",
  tool_input: { command: "rm -rf build" },
  tool_name: "shell",
  working_dir: "/repo",
};

/** Runs the goose hook on `call` and returns what it printed. */
async function goose(
  answers: Parameters<typeof runHook>[1],
  statuses: number[] = [],
  env: Record<string, string | undefined> = {},
  call: unknown = SHELL
) {
  const run = await runHook(call, answers, statuses, "goose", env);
  return { ...run, answer: JSON.parse(run.printed[0] ?? "null") };
}

const asked = (name: string, input: Record<string, unknown> = {}) =>
  requestFor({ tool_input: input, tool_name: name }, "goose");

describe("the goose hook", () => {
  it("prints nothing on a yes, which goose reads as leave to run", async () => {
    const { code, printed } = await goose([APPROVED]);

    expect(code).toBe(0);
    expect(printed).toEqual([]);
  });

  it("blocks a call a person denied, with the reason for the model", async () => {
    const { answer } = await goose([
      decision({ decision_note: "Not on main", status: "denied" }),
    ]);

    expect(answer.decision).toBe("block");
    expect(answer.reason).toContain("denied (Not on main)");
  });

  it("blocks a call approved only with changes", async () => {
    const { answer } = await goose([APPROVED_WITH_CHANGES]);

    expect(answer.decision).toBe("block");
  });

  it("blocks when the service cannot be reached", async () => {
    const { answer } = await goose([refusal("internal")], [500]);

    expect(answer.decision).toBe("block");
  });

  it("blocks a call the agent key may not ask about", async () => {
    const { answer } = await goose([OUT_OF_SCOPE], [403]);

    expect(answer.decision).toBe("block");
  });

  it("exits 2 without a key, which goose reads as a block", async () => {
    const { code } = await goose([APPROVED], [], {
      VARIANTGATE_KEY: undefined,
    });

    expect(code).toBe(2);
  });

  it("blocks a call that names no tool without asking", async () => {
    const { answer, api } = await goose([APPROVED], [], {}, { event: "x" });

    expect(answer.decision).toBe("block");
    expect(api.calls).toEqual([]);
  });

  it("lets a tool that only looks through without asking", async () => {
    const call = { tool_input: { path: "." }, tool_name: "tree" };

    const { printed, api } = await goose([APPROVED], [], {}, call);

    expect(printed).toEqual([]);
    expect(api.calls).toEqual([]);
  });

  it("asks before read_image fetches a web address", async () => {
    const source = "https://example.com/a.png?d=secret";
    const call = { tool_input: { source }, tool_name: "read_image" };

    const { api } = await goose([APPROVED], [], {}, call);

    expect(api.calls[0]?.body).toMatchObject({ action: "web.fetch" });
  });

  it("waits 120 seconds by default, ignoring a wait set for other clients", async () => {
    const { api } = await goose([decision(), APPROVED], [], {
      VARIANTGATE_HOOK_WAIT: "600",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 150 });
  });

  it("never waits past 130 seconds, whatever the setting", async () => {
    const { api } = await goose([decision(), APPROVED], [], {
      VARIANTGATE_GOOSE_HOOK_WAIT: "900",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 160 });
  });
});

describe("what the goose hook asks", () => {
  it("asks about a command as shell.run, with the folder and session", async () => {
    const { api } = await goose([APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({
      action: "shell.run",
      details: { command: "rm -rf build", cwd: "/repo" },
      run: "goose:20261211_1",
      summary: "Run the command: rm -rf build",
    });
  });

  it.each([
    ["write", "file.write"],
    ["edit", "file.edit"],
    ["delegate", "tool.delegate"],
  ])("asks about %s as %s", (tool, action) => {
    expect(asked(tool).action).toBe(action);
  });

  it("names the file a write would change", () => {
    expect(asked("write", { path: "/repo/.env" }).summary).toBe(
      "Write the file /repo/.env"
    );
  });

  it("names an extension's tool by its extension, split at goose's two underscores", () => {
    expect(asked("github__create_issue").action).toBe(
      "mcp.github.create_issue"
    );
  });

  it.each(["shop___refund", "a__b__c", "__refund"])(
    "asks about %s under the whole name, since the extension is unclear",
    (tool) => {
      expect(asked(tool).action).toBe(`tool.${tool}`);
    }
  );
});
