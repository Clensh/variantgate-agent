import { afterEach, describe, expect, it, vi } from "vitest";
import { ApprovalClient } from "./client.js";
import { ApprovalApiError, OutOfScopeError } from "./errors.js";
import {
  APPROVED,
  decision,
  fakeApi,
  OUT_OF_SCOPE,
  refusal,
} from "./test-support.js";

const SEND = { action: "email.send", summary: "Send the invoice" };

describe("asking", () => {
  it("sends the request under the client's agent name", async () => {
    const api = fakeApi([decision()]);

    await api.client.ask({ action: "email.send", summary: "Send it" }, 30);

    expect(api.calls[0]).toMatchObject({
      body: { agent: "mail-bot", summary: "Send it", wait_seconds: 30 },
      method: "POST",
      url: "https://api.example.com/v1/requests",
    });
  });

  it("sends the key as a bearer token", async () => {
    let seen = "";
    const client = new ApprovalClient({
      apiUrl: "https://api.example.com",
      fetch: (_url, init) => {
        seen = new Headers(init?.headers).get("authorization") ?? "";
        return Promise.resolve(Response.json(decision()));
      },
      key: "gl_secret",
    });

    await client.ask({ action: "a", summary: "s" });

    expect(seen).toBe("Bearer gl_secret");
  });
});

describe("the default fetch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is called on its own, as Cloudflare Workers require", async () => {
    vi.stubGlobal("fetch", function strictFetch(this: unknown) {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError("Illegal invocation");
      }
      return Promise.resolve(Response.json(decision()));
    });
    const client = new ApprovalClient({
      apiUrl: "https://a.example",
      key: "k",
    });

    const answer = await client.ask({ action: "a", summary: "s" });

    expect(answer.status).toBe("pending");
  });
});

describe("checking", () => {
  it("asks the API to wait when told to", async () => {
    const api = fakeApi([decision()]);

    await api.client.check("r1", 30);

    expect(api.calls[0]?.url).toBe(
      "https://api.example.com/v1/requests/r1?wait_seconds=30"
    );
  });

  it("does not ask the API to wait by default", async () => {
    const api = fakeApi([decision()]);

    await api.client.check("r1");

    expect(api.calls[0]?.url).toBe("https://api.example.com/v1/requests/r1");
  });
});

describe("refusals", () => {
  it("carry the API's error code and status", async () => {
    const api = fakeApi([refusal("rate_limited")], [429]);

    const failure = api.client.check("r1").catch((error: unknown) => error);

    expect(await failure).toMatchObject({ code: "rate_limited", status: 429 });
  });

  it("name an unreachable API as a network failure", async () => {
    const client = new ApprovalClient({
      apiUrl: "https://api.example.com",
      fetch: () => Promise.reject(new Error("connection refused")),
      key: "gl_test",
    });

    const failure = await client.check("r1").catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApprovalApiError);
    expect(failure).toMatchObject({ code: "network", status: 0 });
  });

  it("still fail cleanly when the answer is not JSON", async () => {
    const client = new ApprovalClient({
      apiUrl: "https://api.example.com",
      fetch: () =>
        Promise.resolve(new Response("bad gateway", { status: 502 })),
      key: "gl_test",
    });

    const failure = await client.check("r1").catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: "unknown", status: 502 });
  });

  it("other than out of scope stay plain ApprovalApiErrors, even on a 403", async () => {
    const api = fakeApi([refusal("forbidden")], [403]);

    const failure = await api.client.ask(SEND).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApprovalApiError);
    expect(failure).not.toBeInstanceOf(OutOfScopeError);
  });
});

describe("an action outside the key's scope", () => {
  it("is refused with an OutOfScopeError carrying the API's message", async () => {
    const api = fakeApi([OUT_OF_SCOPE], [403]);

    const failure = await api.client.ask(SEND).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(OutOfScopeError);
    expect(failure).toMatchObject({
      message: "this agent key may only ask for: deploy.*, refund.create",
      name: "OutOfScopeError",
    });
  });

  it("is still an ApprovalApiError with the API's code and status", async () => {
    const api = fakeApi([OUT_OF_SCOPE], [403]);

    const failure = await api.client.ask(SEND).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApprovalApiError);
    expect(failure).toMatchObject({ code: "action_out_of_scope", status: 403 });
  });
});

describe("withdrawing and reporting", () => {
  it("withdraws by posting to the request", async () => {
    const api = fakeApi([decision({ status: "withdrawn" })]);

    await api.client.withdraw("r1");

    expect(api.calls[0]?.url).toBe(
      "https://api.example.com/v1/requests/r1/withdraw"
    );
  });

  it("reports an outcome with its note", async () => {
    const api = fakeApi([APPROVED]);

    await api.client.reportOutcome("r1", "failed", "SMTP timeout");

    expect(api.calls[0]?.body).toEqual({
      note: "SMTP timeout",
      outcome: "failed",
    });
  });
});
