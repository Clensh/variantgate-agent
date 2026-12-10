import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Gate } from "./gate.js";
import { hookFor, settingsOf } from "./index.js";
import { touchesOpenClaw } from "./self-edit.js";

const ENV = { OPENCLAW_HOME: "/home/ana" };
const CONFIG = "/home/ana/.openclaw/openclaw.json";

function patch(path) {
  return { input: `*** Begin Patch\n*** Add File: ${path}\n+x\n*** End Patch` };
}

test("a write to OpenClaw's config file is asked about", () => {
  assert.equal(touchesOpenClaw("write", { path: CONFIG }, ENV), true);
});

test("an edit through ~ or a relative path into the state folder is asked about", () => {
  assert.equal(
    touchesOpenClaw("edit", { path: "~/.openclaw/x.json" }, ENV),
    true
  );
  assert.equal(
    touchesOpenClaw("edit", { path: "../.openclaw/openclaw.json" }, ENV),
    true
  );
});

test("a patch that adds a file in the state folder is asked about", () => {
  assert.equal(touchesOpenClaw("apply_patch", patch(CONFIG), ENV), true);
});

test("a state folder moved with OPENCLAW_STATE_DIR is still covered", () => {
  const env = { ...ENV, OPENCLAW_STATE_DIR: "/srv/oc" };
  assert.equal(
    touchesOpenClaw("write", { path: "/srv/oc/settings.db" }, env),
    true
  );
});

test("a different spelling of the folder's case is still asked about", () => {
  assert.equal(
    touchesOpenClaw(
      "write",
      { path: "/home/ana/.OpenClaw/OpenClaw.JSON" },
      ENV
    ),
    true
  );
});

test("a path through a symlink into the state folder is asked about", () => {
  const home = mkdtempSync(join(tmpdir(), "vg-oc-"));
  mkdirSync(join(home, ".openclaw"));
  symlinkSync(join(home, ".openclaw"), join(home, "link"));
  const env = { OPENCLAW_HOME: home };

  assert.equal(
    touchesOpenClaw("write", { path: join(home, "link", "state.db") }, env),
    true
  );
});

test("a relative path that climbs out of the workspace is asked about", () => {
  assert.equal(
    touchesOpenClaw("write", { path: "../state/openclaw.sqlite" }, ENV),
    true
  );
});

test("a workspace name followed by .. does not hide another profile's folder", () => {
  const path = "/srv/.openclaw-work/workspace/../openclaw.sqlite";
  assert.equal(touchesOpenClaw("write", { path }, ENV), true);
});

test("a relative path through a symlink in the workspace is asked about", () => {
  const home = mkdtempSync(join(tmpdir(), "vg-oc-"));
  mkdirSync(join(home, ".openclaw", "workspace"), { recursive: true });
  symlinkSync(
    join(home, ".openclaw"),
    join(home, ".openclaw", "workspace", "up")
  );

  assert.equal(
    touchesOpenClaw("write", { path: "up/state.db" }, { OPENCLAW_HOME: home }),
    true
  );
});

test("files in the agent workspace kept inside the state folder are left alone", () => {
  const path = "/home/ana/.openclaw/workspace/app/main.py";
  assert.equal(touchesOpenClaw("write", { path }, ENV), false);
  assert.equal(touchesOpenClaw("write", { path: "notes/todo.md" }, ENV), false);
});

test("climbing out of the workspace by name is still asked about", () => {
  const path = "/home/ana/.openclaw/workspace/../state/openclaw.sqlite";
  assert.equal(touchesOpenClaw("write", { path }, ENV), true);
});

test("ordinary project files and other tools are left alone", () => {
  assert.equal(
    touchesOpenClaw("write", { path: "/home/ana/app/main.py" }, ENV),
    false
  );
  assert.equal(touchesOpenClaw("apply_patch", patch("src/a.ts"), ENV), false);
  assert.equal(touchesOpenClaw("read", { path: CONFIG }, ENV), false);
});

test("the hook asks before a write to the config even with file tools off the list", async () => {
  const asked = [];
  const client = {
    ask: (request) => {
      asked.push(request);
      return Promise.resolve({
        allowed: false,
        id: "r1",
        paused: false,
        status: "denied",
      });
    },
  };
  const hook = hookFor(
    settingsOf({ agentKey: "k" }, {}),
    new Gate(() => client)
  );

  const result = await hook({
    params: { content: "{}", path: CONFIG },
    toolName: "write",
  });

  assert.equal(result.block, true);
  assert.equal(asked[0].summary, `Change the file ${CONFIG}`);
});
