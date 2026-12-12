import { describe, expect, it } from "vitest";
import { type Io, main } from "./cli.js";
import { DEFAULT_API_URL, MISTAKE_EXIT } from "./command.js";
import { fakeApi, refusal } from "./test-support.js";
import { fakeSystem } from "./test-system.js";
import { NPX_COMMAND } from "./version.js";

const ENV = {
  VARIANTGATE_API_URL: "https://api.example.com",
  VARIANTGATE_KEY: "gl_test",
};

function io(env: Io["env"] = ENV) {
  const api = fakeApi([refusal("unauthorized")], [401]);
  const err: string[] = [];
  const fake: Io = {
    ...fakeSystem(env),
    client: () => api.client,
    run: () => Promise.resolve(0),
    stderr: (line) => err.push(line),
    stdin: () => Promise.resolve(""),
    stdout: () => undefined,
  };
  return { err, fake };
}

const cases: [string, string[], string][] = [
  ["no command", [], "No command given."],
  ["an unknown command", ["deploy"], 'Unknown command "deploy".'],
  [
    "ask without a summary",
    ["ask", "--action", "a"],
    "Give both --action and --summary.",
  ],
  [
    "details that are not JSON",
    ["ask", "--action", "a", "--summary", "s", "--details", "{"],
    "--details must be a JSON object.",
  ],
  [
    "details that are a list",
    ["ask", "--action", "a", "--summary", "s", "--details", "[1]"],
    "--details must be a JSON object.",
  ],
  [
    "a timeout that is not a number",
    ["ask", "--action", "a", "--summary", "s", "--timeout", "soon"],
    "--timeout must be a whole number of seconds.",
  ],
  [
    "withdraw without an id",
    ["withdraw"],
    "Give the id of the request to withdraw.",
  ],
  [
    "an outcome that is not known",
    ["outcome", "r1", "maybe"],
    "Give the request id and succeeded or failed.",
  ],
  [
    "an unknown hook",
    ["hook", "windsurf"],
    'Name the agent: "claude-code", "codex", "gemini", "cursor", "copilot", "cline", "opencode", "qwen-code", "kilo", "droid", "amp", "crush" or "pi".',
  ],
  [
    "a name with a space left unquoted",
    ["login", "--name", "Ada", "laptop"],
    'Unexpected "laptop". Quote a name with spaces.',
  ],
  ["logout with an argument", ["logout", "now"], 'Unexpected "now".'],
  [
    "an MCP proxy without a server name",
    ["mcp-proxy", "--", "npx", "server"],
    "Give the server a short name with --name",
  ],
  [
    "an MCP proxy whose server name has a dot",
    ["mcp-proxy", "--name", "git.hub", "--", "npx", "server"],
    "Give the server a short name with --name",
  ],
  [
    "an MCP proxy without the server's command",
    ["mcp-proxy", "--name", "github"],
    "Give the MCP server's command after --.",
  ],
  [
    "an MCP proxy started without its own stdin and stdout",
    ["mcp-proxy", "--name", "github", "--", "npx", "server"],
    "mcp-proxy needs to run with its own stdin and stdout",
  ],
  [
    "an MCP proxy waiting more than an hour",
    ["mcp-proxy", "--name", "github", "--wait", "3601", "--", "npx", "server"],
    "--wait must be a whole number of seconds, at most 3600.",
  ],
];

describe("mistakes", () => {
  it.each(cases)("%s exits 2 and explains", async (_name, argv, message) => {
    const { err, fake } = io();

    expect(await main(argv, fake)).toBe(MISTAKE_EXIT);
    expect(err[0]).toContain(message);
  });

  it("a missing key exits 2 and says what to set", async () => {
    const { err, fake } = io({});

    await main(["withdraw", "r1"], fake);

    expect(err[0]).toContain(
      "Set VARIANTGATE_KEY to an agent key, or run `variantgate login`."
    );
  });

  it("names the npx login for a missing key when it came through npx", async () => {
    const { err, fake } = io({});
    fake.script = "/home/ada/.npm/_npx/4f2a/node_modules/.bin/variantgate";

    await main(["withdraw", "r1"], fake);

    expect(err[0]).toContain(`\`${NPX_COMMAND} login\``);
  });

  it("says a missing key in one line, without the usage text", async () => {
    const { err, fake } = io({});

    const code = await main(["withdraw", "r1"], fake);

    expect(code).toBe(MISTAKE_EXIT);
    expect(err).toEqual([
      "variantgate: Set VARIANTGATE_KEY to an agent key, or run `variantgate login`.",
    ]);
  });

  it("uses the hosted API when no address is set", async () => {
    const { fake } = io({ VARIANTGATE_KEY: "gl_test" });
    const urls: string[] = [];
    const client: Io["client"] = (apiUrl) => {
      urls.push(apiUrl);
      throw new Error("stop");
    };

    await main(["withdraw", "r1"], { ...fake, client });

    expect(urls).toEqual([DEFAULT_API_URL]);
  });

  it("a refusal from the API exits 2 with its message", async () => {
    const { err, fake } = io();

    expect(await main(["withdraw", "r1"], fake)).toBe(MISTAKE_EXIT);
    expect(err[0]).toBe("variantgate: refused: unauthorized");
  });
});
