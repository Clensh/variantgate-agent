import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, copyFile, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { withReviewer } from "../hook-replay.mjs";

const run = promisify(execFile);
const runner = new URL("../../hooks/variantgate.mjs", import.meta.url);

export const read = { input: { paths: ["README.md"] }, name: "read_files" };
export const shell = {
  input: { commands: ["cat README.md"] },
  name: "run_commands",
};
export const refund = {
  input: { order: "sample-42" },
  name: "shop__refund_order",
};
const yes = { allowed: true, paused: false, status: "approved" };
export const cases = [
  ["direct read", read, null, false],
  ["shell denied", shell, { allowed: false, status: "denied" }, true],
  ["shell approved", shell, yes, false],
  ["MCP paused", refund, { ...yes, allowed: false, paused: true }, true],
  [
    "MCP edited",
    refund,
    { ...yes, approved_summary: "Refund another order", changed: true },
    true,
  ],
  ["MCP approved", refund, yes, false],
];

// Run the generated Bash wrapper too. Give setup a PATH with only the local
// bundle and Node. Even a regression to npx cannot download anything here.
export async function withHook(check) {
  const dir = await mkdtemp(join(tmpdir(), "cline trial "));
  try {
    const file = join(dir, "variantgate.mjs");
    const cli = join(dir, "variantgate");
    await copyFile(runner, file);
    await chmod(file, 0o700);
    await symlink(file, cli);
    await symlink(process.execPath, join(dir, "node"));
    const env = { HOME: dir, PATH: dir, VARIANTGATE_CONFIG_DIR: dir };
    const { stdout } = await run(
      process.execPath,
      [cli, "setup", "cline", "--print"],
      { env }
    );
    assert.ok(stdout.includes(" hook cline") && !stdout.includes("npx "));
    return await check(async (tool, credentials = {}) => {
      const event = JSON.stringify({
        hookName: "tool_call",
        tool_call: tool,
        workspaceRoots: ["/demo/cline-trial"],
      });
      const result = await run(
        "/bin/bash",
        ["-c", `{\n${stdout}\n} <<< "$1"`, "hook", event],
        {
          env: { ...env, ...credentials },
          timeout: 115_000,
        }
      );
      const answer = JSON.parse(result.stdout);
      assert.equal(typeof answer.cancel, "boolean");
      return answer;
    });
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

export function simulate(invoke, tool, decision) {
  return withReviewer(decision, (env) => invoke(tool, env), {
    expectRequest: decision !== null,
  });
}

export function inbox(invoke) {
  const {
    HOME,
    XDG_CONFIG_HOME,
    VARIANTGATE_CONFIG_DIR,
    VARIANTGATE_API_URL,
    VARIANTGATE_KEY,
  } = process.env;
  return invoke(shell, {
    HOME,
    VARIANTGATE_API_URL,
    VARIANTGATE_CONFIG_DIR,
    VARIANTGATE_KEY,
    XDG_CONFIG_HOME,
  });
}
