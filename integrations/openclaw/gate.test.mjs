import assert from "node:assert/strict";
import { test } from "node:test";
import { Gate, gated, requestOf, waitSeconds } from "./gate.js";
import { hookFor, settingsOf } from "./index.js";

const CHANGED_SAID = /approved only a changed version in VariantGate: only ls/u;
const PAUSED_SAID = /paused/u;
const DENIED_SAID = /Ana denied this in VariantGate: not today/u;
const NO_KEY_SAID = /no agent key/u;
const APPROVED = {
  allowed: true,
  changed: false,
  id: "r1",
  paused: false,
  status: "approved",
};
const PENDING = { allowed: false, id: "r1", paused: false, status: "pending" };

/** A client that answers each call with the next decision and records it. */
function fakeClient(answers) {
  const calls = [];
  const next =
    (name) =>
    (...args) => {
      calls.push([name, ...args]);
      const answer = answers.shift();
      return answer instanceof Error
        ? Promise.reject(answer)
        : Promise.resolve(answer);
    };
  return {
    ask: next("ask"),
    calls,
    check: next("check"),
    reportOutcome: next("outcome"),
  };
}

function gateWith(client, clock = { t: 0 }) {
  return new Gate(
    () => client,
    () => clock.t
  );
}

test("an explicit unchanged approval lets the call run", async () => {
  const gate = gateWith(fakeClient([APPROVED]));

  assert.equal(await gate.decide("exec", { command: "ls" }, "s", 1), null);
});

test("an approval of a changed version blocks the call and says so on the record", async () => {
  const client = fakeClient([
    { ...APPROVED, approved_summary: "only ls", changed: true },
    {},
  ]);

  const message = await gateWith(client).decide(
    "exec",
    { command: "rm -rf x" },
    "s",
    1
  );

  assert.match(message, CHANGED_SAID);
  assert.equal(client.calls[1][0], "outcome");
});

test("an answer that does not say it is unpaused blocks the call", async () => {
  const gate = gateWith(
    fakeClient([
      { allowed: true, changed: false, id: "r1", status: "approved" },
    ])
  );

  assert.match(await gate.decide("exec", {}, "s", 1), PAUSED_SAID);
});

test("a denial blocks the call with the person's note", async () => {
  const denied = {
    ...PENDING,
    decided_by: "Ana",
    decision_note: "not today",
    status: "denied",
  };

  const message = await gateWith(fakeClient([denied])).decide(
    "exec",
    {},
    "s",
    1
  );

  assert.match(message, DENIED_SAID);
});

test("the same call made again reads the open request instead of asking twice", async () => {
  const client = fakeClient([PENDING, APPROVED]);
  const gate = gateWith(client);

  await gate.decide("exec", { command: "ls" }, "s", 0);
  const second = await gate.decide("exec", { command: "ls" }, "s", 0);

  assert.equal(second, null);
  assert.deepEqual(client.calls[1].slice(0, 2), ["check", "r1"]);
});

test("a different call in the same session is asked about separately", async () => {
  const client = fakeClient([PENDING, PENDING]);
  const gate = gateWith(client);

  await gate.decide("exec", { command: "ls" }, "s", 0);
  await gate.decide("exec", { command: "pwd" }, "s", 0);

  assert.equal(client.calls[1][0], "ask");
});

test("an open request older than fifteen minutes is asked about again", async () => {
  const clock = { t: 0 };
  const client = fakeClient([PENDING, PENDING]);
  const gate = gateWith(client, clock);

  await gate.decide("exec", { command: "ls" }, "s", 0);
  clock.t = 901_000;
  await gate.decide("exec", { command: "ls" }, "s", 0);

  assert.equal(client.calls[1][0], "ask");
});

test("a pending request is checked again until the wait is over", async () => {
  const clock = { t: 0 };
  const client = fakeClient([PENDING, APPROVED]);
  client.ask = () => {
    clock.t = 2000;
    return Promise.resolve(PENDING);
  };

  assert.equal(await gateWith(client, clock).decide("exec", {}, "s", 40), null);
});

test("an approved call runs with exactly the arguments the person saw", async () => {
  const hook = hookFor(
    settingsOf({ agentKey: "k" }, {}),
    gateWith(fakeClient([APPROVED]))
  );

  const result = await hook({ params: { command: "ls" }, toolName: "exec" });

  assert.deepEqual(result, { params: { command: "ls" } });
});

test("a tool outside the list is never asked about", async () => {
  const hook = hookFor(
    settingsOf({ agentKey: "k" }, {}),
    gateWith(fakeClient([]))
  );

  assert.equal(await hook({ params: {}, toolName: "read" }), undefined);
});

test("a gated call without a key is blocked", async () => {
  const hook = hookFor(settingsOf({}, {}), gateWith(fakeClient([])));

  const result = await hook({ params: { command: "ls" }, toolName: "exec" });

  assert.equal(result.block, true);
  assert.match(result.blockReason, NO_KEY_SAID);
});

test("an error while asking blocks the call", async () => {
  const hook = hookFor(
    settingsOf({ agentKey: "k" }, {}),
    gateWith(fakeClient([new Error("down")]))
  );

  const result = await hook({ params: { command: "ls" }, toolName: "exec" });

  assert.deepEqual(result, {
    block: true,
    blockReason:
      "Blocked: VariantGate could not be asked (down). Nothing was run.",
  });
});

test("the key can come from VARIANTGATE_KEY", () => {
  assert.equal(settingsOf({}, { VARIANTGATE_KEY: " gl_x " }).key, "gl_x");
});

test("a name ending in a star covers every tool that starts with it", () => {
  assert.equal(gated("mcp__stripe__refund", ["mcp__stripe__*"]), true);
  assert.equal(gated("mcp__github__merge", ["mcp__stripe__*"]), false);
});

test("an unreadable wait falls back to the default and a long one is capped", () => {
  assert.equal(waitSeconds("soon"), 110);
  assert.equal(waitSeconds(9999), 590);
});

test("the person reads the shell command on one line", () => {
  const request = requestOf("exec", { command: "git push\n  --force" });

  assert.equal(request.summary, "Run in the shell: git push --force");
  assert.equal(request.action, "openclaw.exec");
});
