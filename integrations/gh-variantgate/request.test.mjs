import assert from "node:assert/strict";
import { test } from "node:test";
import { current, plan } from "./request.mjs";

const changed = /head changed/u;
const invalid = /Expected an open pull request/u;
const usage = /gh variantgate preview/u;
const repo = "acme/service";
const head = "a".repeat(40);
const url = "https://github.com/acme/service/pull/42";
const pr = { headRefOid: head, state: "OPEN", url };
const ask = ["ask", repo, "42", head];

test("preview gives a copyable pinned command without preparing a submission", () => {
  const result = plan(["preview", repo, "42"], () => pr);

  assert.equal(result.args, undefined);
  assert.ok(result.preview.endsWith(`gh variantgate ask ${repo} 42 ${head}`));
});

test("approval names the exact head without copying untrusted PR text", () => {
  const { args } = plan(ask, () => ({ ...pr, title: "private title" }));

  assert.deepEqual(args, [
    "ask",
    "--agent",
    "gh-variantgate",
    "--action",
    "github.pr.test",
    "--summary",
    `Run tests for acme/service#42 at ${head}`,
    "--details",
    JSON.stringify({ head, url }),
    "--timeout",
    "120",
  ]);
});

test("a push after preview stops the request", () => {
  const read = () => ({ ...pr, headRefOid: "b".repeat(40) });

  assert.throws(() => plan(ask, read), changed);
});

for (const [reason, change] of [
  ["a merged PR", { state: "MERGED" }],
  ["a closed PR", { state: "CLOSED" }],
  ["a different repository", { url: url.replace("acme", "other") }],
  ["a different PR", { url: url.replace("42", "43") }],
  ["a missing head", { headRefOid: undefined }],
  ["a malformed head", { headRefOid: "main" }],
]) {
  test(`refuses ${reason}`, () => {
    const read = () => ({ ...pr, ...change });

    assert.throws(() => plan(ask, read), invalid);
  });
}

for (const [reason, args] of [
  ["missing SHA", ask.slice(0, 3)],
  ["short SHA", ["ask", repo, "42", "abcdef0"]],
  ["extra flag", [...ask, "--json"]],
  ["non-numeric PR", ["preview", repo, "--help"]],
  ["path traversal", ["preview", "acme/..", "42"]],
  ["other host", ["preview", "example.org/acme/service", "42"]],
  ["unknown command", ["run", repo, "42", head]],
]) {
  test(`rejects ${reason} before contacting GitHub`, () => {
    assert.throws(() => plan(args, () => assert.fail()), usage);
  });
}

test("current branch gives the same pinned preview as an explicit PR", () => {
  assert.deepEqual(
    current(pr),
    plan(["preview", repo, "42"], () => pr)
  );
});

for (const bad of [
  "https://example.org/acme/service/pull/42",
  `${url}/files`,
  `${url}?x`,
  "https://github.com/acme/../pull/42",
]) {
  test(`current branch refuses ${bad}`, () => {
    assert.throws(() => current({ ...pr, url: bad }));
  });
}

test("current branch refuses a merged pull request", () => {
  assert.throws(() => current({ ...pr, state: "MERGED" }), invalid);
});
