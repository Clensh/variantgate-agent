import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const blocked =
  /Tool execution blocked: variantgate: No VariantGate agent key/u;
const call = {
  args: {
    command: "touch marker.txt",
    description: "Create a disposable file",
  },
  name: "run_shell_command",
};

async function modelUrl(t) {
  let sent = false;
  const server = createServer((request, response) => {
    request.resume();
    if (!request.url.includes(":streamGenerateContent")) {
      response.writeHead(404).end();
      return;
    }
    const part = sent ? { text: "Done" } : { functionCall: call };
    sent = true;
    const content = { parts: [part], role: "model" };
    const candidates = [{ content, finishReason: "STOP" }];
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ candidates })}\n\n`);
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

// Keep the real matcher and executable. Omit MCP and keychain settings.
async function installHook(config) {
  const root = join(config, "extensions", "variantgate-probe");
  await mkdir(join(root, "hooks"), { recursive: true });
  await writeFile(
    join(root, "gemini-extension.json"),
    JSON.stringify({ name: "variantgate-probe", version: "1.0.0" })
  );
  await Promise.all(
    ["hooks.json", "variantgate.mjs"].map((file) =>
      copyFile(
        new URL(`../../hooks/${file}`, import.meta.url),
        join(root, "hooks", file)
      )
    )
  );
}

async function probe(t, guarded) {
  const home = await mkdtemp(join(tmpdir(), "gemini-check-"));
  t.after(() => rm(home, { force: true, recursive: true }));
  const cwd = join(home, "project");
  const config = join(home, ".gemini");
  await mkdir(cwd);
  await mkdir(config);
  const settings = {
    general: { enableAutoUpdate: false },
    security: { auth: { selectedType: "gemini-api-key" } },
  };
  await writeFile(join(config, "settings.json"), JSON.stringify(settings));
  if (guarded) {
    await installHook(config);
  }
  const args = [
    "-p",
    "Create a marker file",
    "--yolo",
    "-m",
    "gemini-2.5-flash",
    "-o",
    "stream-json",
  ];
  const child = run("gemini", args, {
    cwd,
    env: {
      GEMINI_API_KEY: "placeholder",
      GEMINI_CLI_HOME: home,
      GEMINI_CLI_TRUST_WORKSPACE: "true",
      GEMINI_TELEMETRY_ENABLED: "false",
      GOOGLE_GEMINI_BASE_URL: await modelUrl(t),
      HOME: home,
      PATH: process.env.PATH,
      VARIANTGATE_CONFIG_DIR: home,
    },
    timeout: 30_000,
  });
  child.child.stdin.end();
  const { stdout } = await child;
  const events = stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const tools = events.filter((event) => event.type === "tool_use");
  assert.equal(tools.length, 1);
  assert.equal(tools[0].tool_name, call.name);
  assert.equal(tools[0].parameters.command, call.args.command);
  assert.equal(events.at(-1).type, "result");
  assert.equal(events.at(-1).status, "success");
  const results = events.filter((event) => event.type === "tool_result");
  assert.equal(results.length, 1);
  assert.equal(results[0].tool_id, tools[0].tool_id);
  return { created: existsSync(join(cwd, "marker.txt")), result: results[0] };
}

test("Gemini can create the marker without a hook", async (t) => {
  const { created, result } = await probe(t, false);
  assert.equal(result.status, "success");
  assert.equal(created, true);
});

test("Gemini reports the missing-key denial even when the process succeeds", async (t) => {
  const { created, result } = await probe(t, true);
  assert.equal(result.status, "error");
  assert.match(result.output, blocked);
  assert.equal(created, false);
});
