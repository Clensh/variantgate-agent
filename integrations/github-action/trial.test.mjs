/** Run the shipped entry point against a scripted reviewer on loopback. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const execute = promisify(execFile);
const pending = {
  allowed: false,
  changed: false,
  id: "trial",
  paused: false,
  status: "pending",
};
const approved = {
  ...pending,
  allowed: true,
  approved_summary: "Deploy abc",
  status: "approved",
};

async function reviewer(t, answer) {
  const calls = [];
  const server = createServer((req, res) => {
    calls.push(`${req.method} ${req.url}`);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(calls.length === 1 ? pending : answer));
  });
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  return { calls, url: `http://127.0.0.1:${server.address().port}` };
}

async function invoke(env) {
  try {
    await execute(process.execPath, ["index.mjs"], {
      cwd: import.meta.dirname,
      env,
      timeout: 5000,
    });
    return 0;
  } catch (error) {
    if (error.code !== 1) {
      throw error;
    }
    return 1;
  }
}

const cases = [
  ["unchanged approval", approved, 0],
  ["denial", { ...pending, status: "denied" }, 1],
  ["expiry", { ...pending, status: "expired" }, 1],
  [
    "changed approval",
    { ...approved, approved_summary: "Deploy staging", changed: true },
    1,
  ],
  ["paused workspace", { ...approved, allowed: false, paused: true }, 1],
  ["inconsistent denial", { ...pending, allowed: true, status: "denied" }, 1],
];

for (const [name, answer, expected] of cases) {
  test(`${name} → exit ${expected}, allowed=${expected === 0}`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "approval-"));
    t.after(() => rm(dir, { force: true, recursive: true }));
    const { calls, url } = await reviewer(t, answer);
    const file = join(dir, "outputs");
    const code = await invoke({
      GITHUB_OUTPUT: file,
      INPUT_ACTION: "deploy.test",
      "INPUT_API-URL": url,
      INPUT_KEY: "local-placeholder",
      INPUT_SUMMARY: "Deploy abc",
    });
    assert.deepEqual(calls, [
      "POST /v1/requests",
      "GET /v1/requests/trial?wait_seconds=30",
    ]);
    assert.equal(code, expected);
    const lines = (await readFile(file, "utf8")).split("\n");
    assert.ok(lines.includes(`status=${answer.status}`));
    assert.ok(lines.includes(`allowed=${expected === 0}`));
  });
}
