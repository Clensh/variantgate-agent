import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { query, replay } from "./trial.mjs";

for (const scenario of ["denied", "edited", "paused"]) {
  it(`keeps the query off the server when ${scenario}`, async () => {
    const result = await replay(scenario);
    assert.deepEqual(
      result.received.map((tool) => tool.name),
      ["list_tables"]
    );
  });
}

it("delivers the exact query once after approval", async () => {
  const result = await replay("approved");
  assert.deepEqual(result.received.slice(1), [query]);
});

it("asks in the trial agent's name", async () => {
  const result = await replay("denied");
  assert.equal(result.request.agent, "mcp-proxy-trial");
});

const command = fileURLToPath(new URL("./run.mjs", import.meta.url));
function run(flags, env) {
  return spawnSync(process.execPath, [command, ...flags], {
    encoding: "utf8",
    env,
    timeout: 10_000,
  });
}

const custom = {
  VARIANTGATE_API_URL: "http://127.0.0.1:1",
  VARIANTGATE_KEY: "test-only",
};
it("runs offline even with an unrelated API and key configured", () => {
  const result = run([], custom);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(
    result.stdout.includes("server received: list_tables, execute_sql")
  );
});

it("declines the inbox trial without an explicit key", () => {
  const result = run(["--inbox"], {});
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes("VARIANTGATE_KEY"));
});

it("declines a custom API without printing the key", () => {
  const result = run(["--inbox"], custom);
  assert.equal(result.status, 2);
  assert.ok(!(result.stdout + result.stderr).includes(custom.VARIANTGATE_KEY));
});

it("rejects extra arguments instead of sending a request", () => {
  const result = run(["--inbox", "--extra"], custom);
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes("Usage"));
});
