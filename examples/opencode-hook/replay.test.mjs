import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import { withReviewer } from "../hook-replay.mjs";

const run = promisify(execFile);
const home = await mkdtemp(join(tmpdir(), "opencode demo "));
after(() => rm(home, { force: true, recursive: true }));
const env = {
  HOME: home,
  PATH: dirname(process.execPath),
  VARIANTGATE_CONFIG_DIR: home,
  XDG_CONFIG_HOME: home,
};

const commandLine = /^const HOOK = .*;$/mu;
before(async () => {
  await copyFile(
    new URL("../../hooks/variantgate.mjs", import.meta.url),
    join(home, "runner.mjs")
  );
  await copyFile(
    new URL("./probe.mjs", import.meta.url),
    join(home, "probe.mjs")
  );
  await run(process.execPath, ["runner.mjs", "setup", "opencode"], {
    cwd: home,
    env: { ...env, VARIANTGATE_KEY: "offline-demo" },
  });
  const plugin = await readFile(
    join(home, "opencode/plugins/variantgate.js"),
    "utf8"
  );
  assert.match(plugin, commandLine);
  // Pin the command to the local bundle so even a cold npm cache works offline.
  await writeFile(
    join(home, "plugin.mjs"),
    plugin.replace(commandLine, 'const HOOK = "node runner.mjs hook opencode";')
  );
});

const shell = { args: { command: "echo hello" }, tool: "bash" };
const approved = { allowed: true, paused: false, status: "approved" };

async function probe(event, reviewer = {}) {
  const { stdout } = await run(
    process.execPath,
    ["probe.mjs", JSON.stringify(event)],
    {
      cwd: home,
      env: { ...env, ...reviewer },
      timeout: 10_000,
    }
  );
  return JSON.parse(stdout);
}

test("a direct read passes the plugin and still needs OpenCode's own read rules", async () => {
  const result = await probe({
    args: { filePath: "/demo/.env" },
    tool: "read",
  });
  assert.equal(result.passed, true);
});

test("a shell command without a key stops before execution", async () => {
  const result = await probe(shell);
  assert.equal(result.passed, false);
  assert.ok(result.reason.includes("No VariantGate agent key"));
});

test("a denied shell command returns the reviewer's reason", async () => {
  const denied = {
    allowed: false,
    decision_note: "Keep it local",
    paused: false,
    status: "denied",
  };
  const result = await withReviewer(denied, (reviewer) =>
    probe(shell, reviewer)
  );
  assert.equal(result.request.action, "shell.run");
  assert.equal(result.request.details.command, shell.args.command);
  assert.equal(result.passed, false);
  assert.ok(result.reason.includes("Keep it local"));
});

test("a pause blocks a previously approved file write", async () => {
  const write = {
    args: { content: "draft", filePath: "/demo/report.txt" },
    tool: "write",
  };
  const paused = { ...approved, allowed: false, paused: true };
  const result = await withReviewer(paused, (reviewer) =>
    probe(write, reviewer)
  );
  assert.equal(result.request.action, "file.write");
  assert.equal(result.passed, false);
});

test("an approved MCP call locks the reviewed order against later edits", async () => {
  const refund = { args: { order: { id: 42 } }, tool: "shop_refund" };
  const result = await withReviewer(approved, (reviewer) =>
    probe(refund, reviewer)
  );
  assert.equal(result.request.action, "mcp.shop.refund");
  assert.equal(result.passed, true);
  assert.equal(result.frozen, true);
  assert.equal(result.edited, false);
});
