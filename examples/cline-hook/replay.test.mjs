import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { withReviewer } from "../hook-replay.mjs";
import { cases, shell, simulate, withHook } from "./trial.mjs";

const run = promisify(execFile);
const script = fileURLToPath(new URL("./run.mjs", import.meta.url));

for (const [label, tool, decision, cancel] of cases) {
  test(`${label} returns cancel=${cancel}`, async () => {
    const result = await withHook((invoke) => simulate(invoke, tool, decision));
    assert.equal(result.cancel, cancel);
    if (decision) {
      assert.equal(
        result.request.action,
        tool === shell ? "shell.run" : "mcp.shop.refund_order"
      );
      assert.deepEqual(result.request.details, {
        folder: "/demo/cline-trial",
        ...tool.input,
      });
    }
  });
}

test("a missing key cancels the command", async () => {
  const result = await withHook((invoke) => invoke(shell));
  assert.equal(result.cancel, true);
});

async function cli(args, env) {
  try {
    const { stdout } = await run(process.execPath, [script, ...args], { env });
    return { code: 0, stdout };
  } catch (error) {
    return { code: error.code, stdout: error.stdout };
  }
}

test("the inbox option forwards just one synthetic command", async () => {
  const result = await withReviewer(
    { allowed: true, status: "approved" },
    (env) => cli(["--inbox"], env)
  );
  assert.equal(result.code, 0);
  assert.ok(result.stdout.includes("cancel=false"));
  assert.deepEqual(result.request.details.commands, ["cat README.md"]);
});

test("inbox denial exits unsuccessfully", async () => {
  const result = await withReviewer(
    { allowed: false, status: "denied" },
    (env) => cli(["--inbox"], env)
  );
  assert.equal(result.code, 1);
  assert.ok(result.stdout.includes("cancel=true"));
});

test("extra arguments cannot opt into a live request", async () => {
  const result = await withReviewer(
    null,
    (env) => cli(["--inbox", "extra"], env),
    { expectRequest: false }
  );
  assert.equal(result.code, 2);
});
