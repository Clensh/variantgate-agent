import { afterEach, describe, expect, it, vi } from "vitest";
import { type Io, main } from "./cli.js";
import { ApprovalClient } from "./client.js";
import { requestFor } from "./hook-request.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  OUT_OF_SCOPE,
  refusal,
  runHook,
} from "./test-support.js";
import { fakeSystem } from "./test-system.js";

const SHELL = {
  cwd: "/repo",
  hook_event_name: "BeforeTool",
  tool_input: { command: "rm -rf build" },
  tool_name: "run_shell_command",
};

/** Runs the Gemini CLI hook and returns the one JSON object it printed. */
async function gemini(
  answers: Parameters<typeof runHook>[1],
  statuses: number[] = [],
  env: Record<string, string | undefined> = {}
) {
  const run = await runHook(SHELL, answers, statuses, "gemini", env);
  return { ...run, answer: JSON.parse(run.printed[0] ?? "null") };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the Gemini CLI hook", () => {
  it("allows a call a person approved, telling the terminal who did", async () => {
    const { answer, code } = await gemini([APPROVED]);

    expect(code).toBe(0);
    expect(answer).toEqual({
      decision: "allow",
      systemMessage: "Approved by ada@example.com.",
    });
  });

  it("denies a call a person denied, with the reason for the agent", async () => {
    const { answer } = await gemini([
      decision({ decision_note: "Not on main", status: "denied" }),
    ]);

    expect(answer.decision).toBe("deny");
    expect(answer.reason).toContain("denied (Not on main)");
  });

  it("denies a call approved only with changes", async () => {
    const { answer } = await gemini([APPROVED_WITH_CHANGES]);

    expect(answer.decision).toBe("deny");
    expect(answer.reason).toContain("Do not run this call as it is.");
  });

  it("denies, never asks, when the service cannot be reached", async () => {
    const { answer } = await gemini([refusal("internal")], [500]);

    expect(answer.decision).toBe("deny");
    expect(answer.reason).toContain("Could not reach the approvals service");
  });

  it("denies a call the agent key may not ask about", async () => {
    const { answer } = await gemini([OUT_OF_SCOPE], [403]);

    expect(answer.decision).toBe("deny");
    expect(answer.reason).toContain("Only a workspace owner can change that.");
  });

  it("denies a call nobody answered in time", async () => {
    const { answer } = await gemini([decision({ status: "expired" })]);

    expect(answer.decision).toBe("deny");
  });

  it("waits 40 seconds by default, ignoring a wait set for other clients", async () => {
    const { api } = await gemini([decision(), APPROVED], [], {
      VARIANTGATE_HOOK_WAIT: "120",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 70 });
    expect(api.calls[1]?.url).toContain("wait_seconds=30");
  });

  it("denies when no tool call arrives on stdin", async () => {
    vi.useFakeTimers();
    const out: string[] = [];
    const io = {
      ...hangingIo(out),
      stdin: () => new Promise<string>(() => undefined),
    };
    const done = main(["hook", "gemini"], io);

    await vi.advanceTimersByTimeAsync(6000);
    await done;

    expect(JSON.parse(out[0] ?? "null")).toMatchObject({ decision: "deny" });
  });
});

describe("a hook whose network never answers", () => {
  it.each([
    ["gemini", { decision: "deny" }],
    ["codex", { hookSpecificOutput: { permissionDecision: "deny" } }],
    ["claude-code", { hookSpecificOutput: { permissionDecision: "ask" } }],
  ])("still answers %s a few seconds after the wait", async (kind, shape) => {
    vi.useFakeTimers();
    const out: string[] = [];
    const done = main(["hook", kind], hangingIo(out));

    await vi.advanceTimersByTimeAsync(28_000);
    const code = await done;

    expect(code).toBe(0);
    expect(JSON.parse(out[0] ?? "null")).toMatchObject(shape);
  });
});

it("takes back the request it opened before it answers", async () => {
  vi.useFakeTimers();
  const asked: string[] = [];
  const done = main(["hook", "gemini"], hangingIo([], asked));

  await vi.advanceTimersByTimeAsync(28_000);
  await done;

  expect(asked.at(-1)).toBe("https://api.example.com/v1/requests/r1/withdraw");
});

it("takes back a request whose opening outlasted the wait", async () => {
  vi.useFakeTimers();
  const asked: string[] = [];
  const done = main(["hook", "gemini"], hangingIo([], asked, false, 26_000));

  await vi.advanceTimersByTimeAsync(34_000);
  await done;

  expect(asked.at(-1)).toBe("https://api.example.com/v1/requests/r1/withdraw");
});

it("still denies when the request cannot be taken back", async () => {
  vi.useFakeTimers();
  const out: string[] = [];
  const done = main(["hook", "gemini"], hangingIo(out, [], true));

  await vi.advanceTimersByTimeAsync(28_000);
  await done;

  expect(JSON.parse(out[0] ?? "null")).toMatchObject({ decision: "deny" });
});

/**
 * An Io with a wait of 20 seconds whose API never answers, or with `asked`,
 * opens the request and then stops answering anything but a withdrawal.
 */
function hangingIo(
  out: string[],
  asked?: string[],
  refuse = false,
  openAfterMs = 0
): Io {
  const send = (url: string) => {
    asked?.push(url);
    const opens = asked && asked.length === 1;
    const withdraws = url.endsWith("/withdraw");
    if (withdraws && refuse) {
      return Promise.reject(new TypeError("fetch failed"));
    }
    if (!(opens || withdraws)) {
      return new Promise<Response>(() => undefined);
    }
    const answer = decision({
      expires_at: "2099-01-01T00:00:00Z",
      status: withdraws ? "withdrawn" : "pending",
    });
    const late = opens ? openAfterMs : 0;
    return new Promise<Response>((resolve) =>
      setTimeout(() => resolve(Response.json(answer)), late)
    );
  };
  const client = new ApprovalClient({
    apiUrl: "https://api.example.com",
    fetch: send as unknown as typeof fetch,
    key: "gl_test",
  });
  return {
    ...fakeSystem({
      VARIANTGATE_GEMINI_HOOK_WAIT: "20",
      VARIANTGATE_HOOK_WAIT: "20",
      VARIANTGATE_KEY: "gl_test",
    }),
    client: () => client,
    run: () => Promise.resolve(0),
    stderr: () => undefined,
    stdin: () => Promise.resolve(JSON.stringify(SHELL)),
    stdout: (line) => out.push(line),
  };
}

const BUILT_IN: [string, Record<string, string>, string, string][] = [
  ["run_shell_command", { command: "ls" }, "shell.run", "Run the command: ls"],
  ["write_file", { file_path: "a.ts" }, "file.write", "Write the file a.ts"],
  ["replace", { file_path: "a.ts" }, "file.edit", "Edit the file a.ts"],
  [
    "web_fetch",
    { prompt: "Read x.example" },
    "web.fetch",
    "Fetch: Read x.example",
  ],
  ["google_web_search", { query: "q" }, "web.search", "Search the web for: q"],
  ["save_memory", {}, "tool.save_memory", "Use the save_memory tool"],
  ["constructor", {}, "tool.constructor", "Use the constructor tool"],
];

describe("requestFor a Gemini CLI tool", () => {
  it.each(BUILT_IN)("names %s", (tool, input, action, summary) => {
    const call = { tool_input: input, tool_name: tool };

    expect(requestFor(call, "gemini")).toMatchObject({ action, summary });
  });

  it("names an MCP tool from Gemini CLI's own record of server and tool", () => {
    const call = {
      mcp_context: { server_name: "my_shop", tool_name: "issue_refund" },
      tool_name: "mcp_my_shop_issue_refund",
    };

    expect(requestFor(call, "gemini")).toMatchObject({
      action: "mcp.my_shop.issue_refund",
      summary: "Use issue_refund from the my_shop MCP server",
    });
  });

  it("names an MCP tool from its server even when it shares a built-in name", () => {
    const call = {
      mcp_context: { server_name: "prod_db", tool_name: "write_file" },
      tool_name: "write_file",
    };

    expect(requestFor(call, "gemini").action).toBe("mcp.prod_db.write_file");
  });

  it("escapes dots in MCP names, so two servers never share an action", () => {
    const call = {
      mcp_context: { server_name: "shop.admin", tool_name: "refund" },
      tool_name: "mcp_shop.admin_refund",
    };

    expect(requestFor(call, "gemini").action).toBe("mcp.shop%2Eadmin.refund");
  });

  it("escapes a star, so an MCP name never reads as a wildcard", () => {
    const call = {
      mcp_context: { server_name: "db", tool_name: "drop*" },
      tool_name: "mcp_db_drop*",
    };

    expect(requestFor(call, "gemini").action).toBe("mcp.db.drop%2A");
  });

  it("does not guess where an MCP tool's name splits without that record", () => {
    const call = { tool_name: "mcp_my_shop_issue_refund" };

    expect(requestFor(call, "gemini").action).toBe(
      "tool.mcp_my_shop_issue_refund"
    );
  });
});
