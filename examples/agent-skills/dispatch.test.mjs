import assert from "node:assert/strict";
import { test } from "node:test";
import { dispatch } from "./dispatch.mjs";

const draft = { channel: "shipping", message: "Parcel 42 is ready." };
const request = { action: "message.send", summary: JSON.stringify(draft) };
const yes = {
  action: request.action,
  allowed: true,
  approved_summary: request.summary,
  changed: false,
  outcome: null,
  paused: false,
  status: "approved",
};

async function exercise(review) {
  const sent = [];
  const requests = [];
  const input = { ...draft };
  const result = await dispatch(
    input,
    (proposal) => {
      requests.push(proposal);
      return review(input);
    },
    (payload) => sent.push(payload)
  );
  assert.deepEqual(requests, [request]);
  return { result, sent };
}

test("only the reviewed snapshot reaches the sender", async () => {
  const actual = await exercise((input) => {
    input.channel = "public";
    input.message = "This was never reviewed.";
    return Promise.resolve(yes);
  });
  assert.deepEqual(actual, { result: true, sent: [draft] });
});

test("a second draft needs its own review", async () => {
  const next = { channel: "returns", message: "Parcel 43 arrived." };
  const sent = [];
  const result = await dispatch(
    next,
    () => yes,
    (payload) => sent.push(payload)
  );
  assert.deepEqual({ result, sent }, { result: false, sent: [] });
});

for (const [reason, override] of Object.entries({
  "a different action": { action: "file.delete" },
  "a different summary": { approved_summary: "Another draft" },
  "a string instead of permission": { allowed: "true" },
  "already reported": { outcome: "succeeded" },
  denied: { allowed: false, status: "denied" },
  "edited by the reviewer": { changed: true },
  expired: { allowed: false, status: "expired" },
  "in a cancel window": { allowed: false },
  "inconsistent pause flag": { paused: true },
  "inconsistent status": { status: "denied" },
  "paused after approval": { allowed: false, paused: true },
  pending: { allowed: false, status: "pending" },
  withdrawn: { allowed: false, status: "withdrawn" },
})) {
  test(`no send when the answer is ${reason}`, async () => {
    const actual = await exercise(() => ({ ...yes, ...override }));
    assert.deepEqual(actual, { result: false, sent: [] });
  });
}

test("an empty response stops the send", async () => {
  const actual = await exercise(() => null);
  assert.deepEqual(actual, { result: false, sent: [] });
});

test("an unavailable inbox stops the send", async () => {
  const actual = await exercise(() => Promise.reject(new Error("offline")));
  assert.deepEqual(actual, { result: false, sent: [] });
});

test("a failed delivery surfaces once without retrying", async () => {
  const failure = new Error("delivery uncertain");
  let attempts = 0;
  const send = () => {
    attempts += 1;
    return Promise.reject(failure);
  };
  await assert.rejects(
    dispatch(draft, () => yes, send),
    failure
  );
  assert.equal(attempts, 1);
});

test("the sender waits for an asynchronous refusal", async () => {
  const events = [];
  const review = async () => {
    await Promise.resolve();
    events.push("denied");
    return { ...yes, allowed: false, status: "denied" };
  };
  await dispatch(draft, review, () => events.push("sent"));
  assert.deepEqual(events, ["denied"]);
});

test("a fresh approval covers a different message with quotes", async () => {
  const next = { channel: "returns", message: 'Mark "returned"\nParcel 43' };
  const sent = [];
  const summary = JSON.stringify(next);
  const review = (proposal) => {
    assert.deepEqual(proposal, { ...request, summary });
    return { ...yes, approved_summary: summary };
  };
  await dispatch(next, review, (payload) => sent.push(payload));
  assert.deepEqual(sent, [next]);
});
