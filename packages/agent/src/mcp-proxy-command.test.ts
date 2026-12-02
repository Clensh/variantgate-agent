import { describe, expect, it } from "vitest";
import { type Io, main } from "./cli.js";
import { lookOnlyOf } from "./mcp-proxy-command.js";
import { Pipe } from "./test-mcp-pipe.js";
import { APPROVED, fakeApi } from "./test-support.js";
import { fakeSystem } from "./test-system.js";

const KEY = {
  VARIANTGATE_API_URL: "https://api.example.com",
  VARIANTGATE_KEY: "gl_test",
};
const PROXY_RUN = /^mcp-proxy:[0-9a-f-]{36}$/u;
const CALL =
  '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"push_files","arguments":{}}}';

/** `variantgate mcp-proxy` with the client's `lines`, a server that exits 3, and `env`. */
async function runProxy(argv: string[], lines: string[], env: Io["env"] = KEY) {
  const api = fakeApi([APPROVED]);
  const client = new Pipe();
  const written = new Pipe();
  const output = new Pipe();
  const started: string[][] = [];
  const err: string[] = [];
  const interrupts: (() => Promise<unknown>)[] = [];
  let stopped: (code: number) => void = () => undefined;
  const exited = new Promise<number>((resolve) => {
    stopped = resolve;
  });
  for (const line of lines) {
    client.push(line);
  }
  const io: Io = {
    ...fakeSystem(env),
    client: () => api.client,
    mcp: {
      input: () => client,
      start: (command, args) => {
        started.push([command, ...args]);
        return {
          end: () => {
            output.close();
            stopped(3);
          },
          exited,
          lines: output,
          stop: () => undefined,
          // The server answers each message with an empty result.
          write: (line) => {
            written.push(line);
            output.push(
              `{"jsonrpc":"2.0","id":${JSON.parse(line).id},"result":{}}`
            );
            client.close();
          },
        };
      },
    },
    onInterrupt: (cleanUp) => interrupts.push(cleanUp),
    run: () => Promise.resolve(0),
    stderr: (line) => err.push(line),
    stdin: () => Promise.resolve(""),
    // The client goes once its call is answered or sent on.
    stdout: () => client.close(),
  };
  const code = await main(["mcp-proxy", ...argv], io);
  return { api, code, err, interrupts, started, written };
}

describe("variantgate mcp-proxy", () => {
  it("starts the server's command and ends with its exit code", async () => {
    const run = await runProxy(
      [
        "--name",
        "github",
        "--",
        "docker",
        "run",
        "-i",
        "ghcr.io/github/github-mcp-server",
      ],
      [CALL]
    );

    expect(run.started).toEqual([
      ["docker", "run", "-i", "ghcr.io/github/github-mcp-server"],
    ]);
    expect(run.code).toBe(3);
  });

  it("asks under the server's name before a call reaches the server", async () => {
    const run = await runProxy(
      ["--name", "github", "--", "npx", "server"],
      [CALL]
    );

    expect(run.api.calls[0]?.body).toMatchObject({
      action: "mcp.github.push_files",
    });
    expect(run.written.lines).toEqual([CALL]);
  });

  it("asks every call in one run of its own", async () => {
    const run = await runProxy(["--name", "github", "--", "npx", "s"], [CALL]);

    expect(run.api.calls[0]?.body?.run).toMatch(PROXY_RUN);
  });

  it("asks in the run VARIANTGATE_RUN names when it is set", async () => {
    const env = { ...KEY, VARIANTGATE_RUN: "nightly-42" };

    const run = await runProxy(["--name", "github", "--", "s"], [CALL], env);

    expect(run.api.calls[0]?.body?.run).toBe("nightly-42");
  });

  it("says on stderr that calls are refused while there is no key", async () => {
    const run = await runProxy(
      ["--name", "github", "--", "npx", "server"],
      [CALL],
      {}
    );

    expect(run.err[0]).toContain(
      "Until then every tool but the look-only ones is refused."
    );
    expect(run.api.calls).toHaveLength(0);
  });

  it("reads look-only tools given as lists and as repeated options", () => {
    const names = lookOnlyOf(["get_me, list_issues", "search_code", ""]);

    expect([...names]).toEqual(["get_me", "list_issues", "search_code"]);
  });

  it("reports how an approved call went once the server answers", async () => {
    const run = await runProxy(
      ["--name", "github", "--", "npx", "server"],
      [CALL]
    );

    expect(run.api.calls.map((call) => call.url)).toContain(
      "https://api.example.com/v1/requests/r1/outcome"
    );
  });

  it("keeps a request open as long as --timeout says", async () => {
    const run = await runProxy(
      [
        "--name",
        "github",
        "--wait",
        "10",
        "--timeout",
        "600",
        "--",
        "npx",
        "server",
      ],
      [CALL]
    );

    expect(run.api.calls[0]?.body).toMatchObject({ ttl_seconds: 600 });
  });

  it("withdraws what is still open when it is interrupted", async () => {
    const run = await runProxy(
      ["--name", "github", "--", "npx", "server"],
      [CALL]
    );

    const cleanUp = run.interrupts[0]?.();

    await expect(cleanUp).resolves.toBeUndefined();
  });

  it("with --pin-tools, refuses a call to a tool no person approved", async () => {
    const init =
      '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"clientInfo":{"name":"Cursor"}}}';
    const run = await runProxy(
      ["--name", "github", "--pin-tools", "--", "npx", "server"],
      [init, CALL]
    );

    expect(run.written.lines).toEqual([init]);
    expect(run.api.calls).toHaveLength(0);
  });
});
