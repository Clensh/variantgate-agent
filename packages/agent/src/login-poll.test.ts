import { describe, expect, it } from "vitest";
import { APPROVED_EXIT, MISTAKE_EXIT } from "./command.js";
import { intervalMs, localDeadline } from "./login-poll.js";
import {
  CONNECTED,
  login,
  PENDING,
  type Reply,
  refused,
  START,
  started,
  UNKNOWN_CODE,
} from "./test-login.js";
import { SAVED_PATH } from "./test-system.js";

const [, APPROVAL] = CONNECTED as [Reply, Reply];
const NO_ANSWER: Reply = [0, new Error("socket hang up")];
const START_AT = Date.parse("2026-11-21T10:00:00Z");
const MINUTE = 60_000;

function total(waits: number[]): number {
  return waits.reduce((sum, ms) => sum + ms, 0);
}

describe("a check that fails while waiting", () => {
  it.each([
    ["no answer", NO_ANSWER],
    ["a server error", refused(503)],
    ["a busy API", refused(429)],
  ])("is asked again after %s, and the key is saved", async (_name, reply) => {
    const { code, files } = await login([START, reply, APPROVAL]);

    expect(code).toBe(APPROVED_EXIT);
    expect(files.stored.has(SAVED_PATH)).toBe(true);
  });

  it("asks again more slowly each time, up to 30 seconds", async () => {
    const failures = new Array<Reply>(6).fill(refused(503));

    const { system } = await login([START, ...failures, APPROVAL]);

    expect(system.waits).toEqual([
      3000, 3000, 6000, 12_000, 24_000, 30_000, 30_000,
    ]);
  });

  it("goes back to the interval once a check works", async () => {
    const busy = refused(503);

    const { system } = await login([START, busy, busy, PENDING, APPROVAL]);

    expect(system.waits).toEqual([3000, 3000, 6000, 3000]);
  });

  it("waits as long as the API's Retry-After says", async () => {
    const busy: Reply = [429, null, { "retry-after": "20" }];

    const { system } = await login([START, busy, APPROVAL]);

    expect(system.waits).toEqual([3000, 20_000]);
  });

  it("says why it is asking again", async () => {
    const { err } = await login([START, NO_ANSWER, APPROVAL]);

    expect(err).toContain(
      "Could not check the login (socket hang up). Asking again in 3 s."
    );
  });

  it("gives up when the login's time is up", async () => {
    const { code, err, system } = await login([START, refused(503)]);

    expect(code).toBe(MISTAKE_EXIT);
    expect(err.at(-1)).toContain("expired");
    expect(total(system.waits)).toBe(10 * MINUTE);
  });
});

describe("how long a login is waited for", () => {
  const lifetimes: [string, unknown, number][] = [
    ["what the API says is left", 600, 10 * MINUTE],
    ["at least a minute", 5, MINUTE],
    ["at most 15 minutes", 7200, 15 * MINUTE],
    ["10 minutes when the API does not say", undefined, 10 * MINUTE],
    ["10 minutes for nonsense", "soon", 10 * MINUTE],
    ["10 minutes for no time at all", 0, 10 * MINUTE],
    ["10 minutes for an endless time", Number.POSITIVE_INFINITY, 10 * MINUTE],
  ];

  it.each(lifetimes)("is %s", (_name, expiresIn, ms) => {
    expect(localDeadline(START_AT, expiresIn)).toBe(START_AT + ms);
  });

  it("ignores expires_at, which is on the API's clock", async () => {
    const past = started({ expires_at: "2026-11-21T09:50:00Z" });

    const { code, calls } = await login([past, PENDING, APPROVAL]);

    expect(code).toBe(APPROVED_EXIT);
    expect(calls).toHaveLength(3);
  });

  it("stops once the time worked out at the start is up", async () => {
    const soon = started({ expires_in_seconds: 5 });

    const { code, system } = await login([soon, PENDING]);

    expect(code).toBe(MISTAKE_EXIT);
    expect(total(system.waits)).toBe(MINUTE);
  });
});

describe("how often a login is checked", () => {
  it.each([
    ["what the API says", 5, 5000],
    ["at least once a second", 0.2, 1000],
    ["every 3 seconds when the API does not say", undefined, 3000],
    ["every 3 seconds for nonsense", Number.NaN, 3000],
  ])("is %s", (_name, seconds, ms) => {
    expect(intervalMs(seconds)).toBe(ms);
  });

  it("never asks in a tight loop when the API gives no interval", async () => {
    const vague = started({ interval_seconds: Number.NaN });

    const { system } = await login([vague, refused(503), PENDING, APPROVAL]);

    expect(system.waits).toEqual([3000, 3000, 3000]);
  });
});

describe("a key reply that may have been lost", () => {
  it("is reported when a 404 follows a failed check", async () => {
    const { code, err } = await login([START, NO_ANSWER, UNKNOWN_CODE]);

    expect(code).toBe(MISTAKE_EXIT);
    expect(err.at(-1)).toBe(
      "The connection broke while the key was being sent, so a key named ada-laptop may have been made without reaching this computer. Revoke it on your workspace's Agents page, then run `variantgate login` again."
    );
  });

  it("is not reported for a 404 after a check that worked", async () => {
    const { err } = await login([START, NO_ANSWER, PENDING, UNKNOWN_CODE]);

    expect(err.at(-1)).toContain("unknown or was already used");
  });
});

describe("an answer that is not the API's", () => {
  it.each([
    ["a page that is not JSON", [200, "<html>"] as Reply],
    ["JSON without a status", [200, { ok: true }] as Reply],
    ["an approval without a key", [200, { status: "approved" }] as Reply],
    ["a 404 that is not the API's own", [404, "Not Found"] as Reply],
    ["a 404 with another code", refused(404)],
  ])("is asked again: %s", async (_name, reply) => {
    const { code, err } = await login([START, reply, APPROVAL]);

    expect(code).toBe(APPROVED_EXIT);
    expect(err.some((line) => line.startsWith("Could not check"))).toBe(true);
  });
});
