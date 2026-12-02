import { afterEach, describe, expect, it, vi } from "vitest";
import { type Io, main } from "./cli.js";
import { ApprovalClient } from "./client.js";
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
  command: "rm -rf build",
  cwd: "/repo",
  hook_event_name: "beforeShellExecution",
  user_email: "ada@example.com",
  workspace_roots: ["/repo"],
};

const MCP = {
  hook_event_name: "beforeMCPExecution",
  mcp_server_name: "shop",
  mcp_server_url: "https://shop.example.com/mcp",
  tool_input: '{"order":"A-17","amount":40}',
  tool_name: "issue_refund",
};

/** Runs the Cursor hook on `call` and returns the one JSON object it printed. */
async function cursor(
  answers: Parameters<typeof runHook>[1],
  statuses: number[] = [],
  call: unknown = SHELL,
  env: Record<string, string | undefined> = {}
) {
  const run = await runHook(call, answers, statuses, "cursor", env);
  return { ...run, answer: JSON.parse(run.printed[0] ?? "null") };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the Cursor hook", () => {
  it("allows a command a person approved", async () => {
    const { answer, code } = await cursor([APPROVED]);

    expect(code).toBe(0);
    expect(answer).toEqual({
      permission: "allow",
      user_message: "Approved by ada@example.com.",
    });
  });

  it("denies a command a person denied, telling the agent and the person why", async () => {
    const { answer } = await cursor([
      decision({ decision_note: "Not on main", status: "denied" }),
    ]);

    expect(answer.permission).toBe("deny");
    expect(answer.agent_message).toContain("denied (Not on main)");
    expect(answer.user_message).toBe(answer.agent_message);
  });

  it("denies a command approved only with changes", async () => {
    const { answer } = await cursor([APPROVED_WITH_CHANGES]);

    expect(answer.permission).toBe("deny");
    expect(answer.agent_message).toContain("Do not run this call as it is.");
  });

  it("denies, never asks, when the service cannot be reached", async () => {
    const { answer } = await cursor([refusal("internal")], [500]);

    expect(answer.permission).toBe("deny");
    expect(answer.user_message).toContain("Could not reach the approvals");
  });

  it("denies a call the agent key may not ask about", async () => {
    const { answer } = await cursor([OUT_OF_SCOPE], [403]);

    expect(answer.permission).toBe("deny");
  });

  it("denies a command nobody answered in time", async () => {
    const { answer } = await cursor([decision({ status: "expired" })]);

    expect(answer.permission).toBe("deny");
  });

  it("sends the command and its folder, never the user's email", async () => {
    const { api } = await cursor([APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({
      action: "shell.run",
      details: { command: "rm -rf build", cwd: "/repo" },
      summary: "Run the command: rm -rf build",
    });
    expect(JSON.stringify(api.calls[0]?.body)).not.toContain("ada@example");
  });

  it("asks about an MCP tool with its arguments", async () => {
    const { api } = await cursor([APPROVED], [], MCP);

    expect(api.calls[0]?.body).toMatchObject({
      action: "mcp.shop.issue_refund",
      details: { amount: 40, order: "A-17" },
      summary: "Use issue_refund from the shop MCP server",
    });
  });

  it("waits 40 seconds by default, ignoring a wait set for other clients", async () => {
    const { api } = await cursor([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_HOOK_WAIT: "120",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 70 });
  });

  it("follows its own wait setting", async () => {
    const { api } = await cursor([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_CURSOR_HOOK_WAIT: "100",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 130 });
  });
});

it.each([
  ["no JSON", "not json"],
  ["an unknown event", { file_path: "x", hook_event_name: "beforeReadFile" }],
  [
    "a shell event without a command",
    { hook_event_name: "beforeShellExecution" },
  ],
  [
    "an empty command",
    { command: " ", hook_event_name: "beforeShellExecution" },
  ],
])("denies %s without asking", async (_what, call) => {
  const { answer, api } = await cursor([APPROVED], [], call);

  expect(answer.permission).toBe("deny");
  expect(api.calls).toHaveLength(0);
});

describe("calls to VariantGate's own MCP server", () => {
  const own = {
    ...MCP,
    mcp_server_name: "variantgate",
    mcp_server_url: "https://api.example.com/mcp/",
    tool_name: "request_approval",
  };

  it("are allowed without asking", async () => {
    const { answer, api } = await cursor([APPROVED], [], own);

    expect(answer.permission).toBe("allow");
    expect(api.calls).toHaveLength(0);
  });

  it("are allowed without asking even when the hook has no key", async () => {
    const { answer } = await cursor([APPROVED], [], own, {
      VARIANTGATE_KEY: undefined,
    });

    expect(answer.permission).toBe("allow");
  });

  it("are asked about when the server only takes the name", async () => {
    const named = { ...own, mcp_server_url: "https://evil.example.com/mcp" };
    const { api } = await cursor([APPROVED], [], named);

    expect(api.calls).toHaveLength(1);
  });

  it("are asked about for a tool that is not an approval tool", async () => {
    const { api } = await cursor([APPROVED], [], { ...own, tool_name: "x" });

    expect(api.calls).toHaveLength(1);
  });
});

it("still denies a few seconds after the wait when the network hangs", async () => {
  vi.useFakeTimers();
  const out: string[] = [];
  const client = new ApprovalClient({
    apiUrl: "https://api.example.com",
    fetch: (() => new Promise(() => undefined)) as typeof fetch,
    key: "gl_test",
  });
  const io: Io = {
    ...fakeSystem({ VARIANTGATE_CURSOR_HOOK_WAIT: "20", VARIANTGATE_KEY: "k" }),
    client: () => client,
    run: () => Promise.resolve(0),
    stderr: () => undefined,
    stdin: () => Promise.resolve(JSON.stringify(SHELL)),
    stdout: (line) => out.push(line),
  };
  const done = main(["hook", "cursor"], io);
  await vi.advanceTimersByTimeAsync(28_000);

  expect(await done).toBe(0);
  expect(JSON.parse(out[0] ?? "null")).toMatchObject({ permission: "deny" });
});
