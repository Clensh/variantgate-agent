import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, goesAhead, requestOf, whyNot } from "./gate.mjs";

const INPUTS = {
  action: "deploy.production",
  key: "vg_k",
  summary: "Deploy abc to production",
};
const ENV = {
  GITHUB_REPOSITORY: "acme/shop",
  GITHUB_RUN_ID: "42",
  GITHUB_SHA: "abc",
};
const NO_KEY_SAID = /No agent key.*forks/u;
const BAD_DETAILS_SAID = /details must be a JSON object/u;
const CHANGED_SAID = /changed version \("Deploy to staging"\)/u;
const PAUSED_SAID = /paused/u;
const CURRENCY_SAID = /currency/u;
const PENDING = {
  allowed: false,
  changed: false,
  id: "r1",
  paused: false,
  status: "pending",
};
const APPROVED = { ...PENDING, allowed: true, status: "approved" };

/** A client that answers each call with the next decision and counts checks. */
function fakeClient(answers) {
  const client = {
    ask: () => Promise.resolve(answers.shift()),
    check: () => {
      client.checks += 1;
      return Promise.resolve(answers.shift());
    },
    checks: 0,
  };
  return client;
}

const time = (clock = { t: 0 }) => ({
  now: () => clock.t,
  sleep: (ms) => {
    clock.t += ms;
    return Promise.resolve();
  },
});

test("a step without a key stops before asking and says why", () => {
  assert.throws(() => requestOf({ ...INPUTS, key: "" }, ENV), NO_KEY_SAID);
});

test("details that are not a JSON object stop the step before asking", () => {
  assert.throws(
    () => requestOf({ ...INPUTS, details: "[1]" }, ENV),
    BAD_DETAILS_SAID
  );
});

test("the request carries the run's repository, commit and link", () => {
  const request = requestOf({ ...INPUTS, details: '{"env":"prod"}' }, ENV);

  assert.deepEqual(request.details, {
    env: "prod",
    github: {
      repository: "acme/shop",
      run_url: "https://github.com/acme/shop/actions/runs/42",
      sha: "abc",
    },
  });
});

test("an amount without a currency stops the step before asking", () => {
  assert.throws(
    () => requestOf({ ...INPUTS, amount: "10" }, ENV),
    CURRENCY_SAID
  );
});

test("the agent's name defaults to github-actions", () => {
  assert.equal(requestOf(INPUTS, ENV).agent, "github-actions");
});

test("a pending request is read again until a person approves it", async () => {
  const client = fakeClient([PENDING, PENDING, APPROVED]);

  const decision = await decide(client, {}, time());

  assert.equal(goesAhead(decision), true);
  assert.equal(client.checks, 2);
});

test("an approval still in its cancel window is waited out", async () => {
  const window = {
    ...APPROVED,
    acts_at: "2026-12-11T10:00:00Z",
    allowed: false,
  };
  const client = fakeClient([window, APPROVED]);

  const decision = await decide(client, {}, time());

  assert.equal(goesAhead(decision), true);
});

test("a denial stops the job", async () => {
  const denied = { ...PENDING, status: "denied" };

  const decision = await decide(fakeClient([denied]), {}, time());

  assert.equal(goesAhead(decision), false);
});

test("an approval of a changed version stops the job and names it", () => {
  const changed = {
    ...APPROVED,
    approved_summary: "Deploy to staging",
    changed: true,
  };

  assert.equal(goesAhead(changed), false);
  assert.match(whyNot(changed), CHANGED_SAID);
});

test("an approval while paused stops the job and says it is paused", async () => {
  const paused = { ...APPROVED, allowed: false, paused: true };

  const decision = await decide(fakeClient([paused]), {}, time());

  assert.equal(goesAhead(decision), false);
  assert.match(whyNot(decision), PAUSED_SAID);
});

test("only allowed: true counts as a yes, never a truthy string", () => {
  assert.equal(goesAhead({ ...APPROVED, allowed: "true" }), false);
});

test("a check that answers at once is followed by a pause, not a busy loop", async () => {
  const clock = { t: 0 };

  await decide(fakeClient([PENDING, PENDING, APPROVED]), {}, time(clock));

  assert.equal(clock.t, 5000);
});

for (const status of ["pending", "denied", "expired", "withdrawn", undefined]) {
  test(`an allowed flag cannot override status ${status}`, () => {
    assert.equal(goesAhead({ ...APPROVED, status }), false);
  });
}
for (const [field, value] of [
  ["paused", true],
  ["paused", undefined],
  ["changed", undefined],
  ["changed", "false"],
]) {
  test(`an approval with ${field} set to ${JSON.stringify(value)} stops the job`, () => {
    assert.equal(goesAhead({ ...APPROVED, [field]: value }), false);
  });
}
