import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { withReviewer } from "../hook-replay.mjs";
import { describe, replay } from "./cases.mjs";

const NO_KEY = /No VariantGate agent key/u;
const HEADER =
  /client +unconfigured +denied +expired +paused +edited +approved/u;
const CODEX = /codex +exit 2 +deny +deny +deny +deny +context/u;
const APPROVAL = /Approved by/u;
const USAGE = /Usage/u;
const script = fileURLToPath(new URL("./run.mjs", import.meta.url));
const run = promisify(execFile);

for (const [kind, yes, no, missing] of [
  ["amp", "allow", "deny", "deny"],
  ["crush", "silent", "deny", "exit 2"],
  ["droid", "silent", "deny", "exit 2"],
  ["goose", "silent", "block", "exit 2"],
  ["kilo", "allow", "deny", "deny"],
  ["opencode", "allow", "deny", "deny"],
  ["pi", "allow", "deny", "deny"],
  ["claude-code", "allow", "deny", "exit 2"],
  ["codex", "context", "deny", "exit 2"],
  ["gemini", "allow", "deny", "exit 2"],
  ["cursor", "allow", "deny", "exit 2"],
  ["copilot", "silent", "deny", "deny"],
  ["cline", "cancel=false", "cancel=true", "cancel=true"],
  ["qwen-code", "allow", "deny", "exit 2"],
]) {
  for (const [scenario, expected] of [
    ["denied", no],
    ["expired", no],
    ["paused", no],
    ["edited", no],
    ["approved", yes],
  ]) {
    test(`${kind} reports ${expected} when the request is ${scenario}`, async () => {
      const result = await replay(kind, scenario);
      assert.equal(result.request.action, "shell.run");
      assert.ok(result.request.summary.includes("git push origin main"));
      assert.equal(result.code, 0);
      assert.equal(describe(result), expected);
    });
  }
  test(`${kind} refuses without credentials`, async () => {
    const result = await replay(kind, "unconfigured");
    assert.equal(describe(result), missing);
    assert.match(result.stderr + result.stdout, NO_KEY);
  });
}

test("the summary compares all fourteen clients in the same column order", async () => {
  const { stdout } = await run(process.execPath, [script]);
  assert.match(stdout, HEADER);
  assert.match(stdout, CODEX);
  assert.equal(stdout.trim().split("\n").length, 17);
});

test("the detailed view preserves the actual Codex approval output", async () => {
  const { stdout } = await run(process.execPath, [script, "codex", "approved"]);
  const { hookSpecificOutput } = JSON.parse(JSON.parse(stdout).stdout);
  assert.match(hookSpecificOutput.additionalContext, APPROVAL);
  assert.equal(hookSpecificOutput.permissionDecision, undefined);
});

test("a custom command cannot replace a scenario", async () => {
  await assert.rejects(
    run(process.execPath, [script, "cursor", "echo test"]),
    USAGE
  );
});

async function trial(args, decision) {
  return await withReviewer(
    decision,
    async (env) => {
      try {
        const { stdout } = await run(process.execPath, [script, ...args], {
          env,
        });
        return { code: 0, stdout };
      } catch (error) {
        return { code: error.code, stdout: error.stdout };
      }
    },
    { expectRequest: decision !== null }
  );
}

test("the inbox receives only a fixed greeting", async () => {
  const result = await trial(["goose", "--inbox"], {
    allowed: false,
    decision_note: "private note",
    status: "denied",
  });
  assert.equal(result.request.action, "shell.run");
  assert.equal(
    result.request.details.command,
    "echo variantgate-hook-comparison"
  );
  assert.ok(result.stdout.includes("Hook output: block"));
  assert.ok(!result.stdout.includes("private note"));
});

test("an inbox approval shows the selected hook's response", async () => {
  const result = await trial(["codex", "--inbox"], {
    allowed: true,
    status: "approved",
  });
  assert.ok(result.stdout.includes("Hook output: context"));
});

for (const args of [
  ["unknown", "--inbox"],
  ["pi", "--inbox", "extra"],
  ["--inbox"],
]) {
  test(`invalid arguments ${args.join(" ")} never contact the inbox`, async () => {
    const result = await trial(args, null);
    assert.equal(result.code, 2);
  });
}

test("an offline scenario ignores configured inbox credentials", async () => {
  const result = await trial(["kilo", "approved"], null);
  assert.equal(result.code, 0);
});

test("an unconfigured inbox explains how to log in even for JSON refusals", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "compare-home-"));
  t.after(() => rm(home, { force: true, recursive: true }));
  await assert.rejects(
    run(process.execPath, [script, "pi", "--inbox"], {
      env: { HOME: home, VARIANTGATE_CONFIG_DIR: home },
    }),
    (error) =>
      error.code === 1 &&
      error.stderr.includes("node hooks/variantgate.mjs login")
  );
});
