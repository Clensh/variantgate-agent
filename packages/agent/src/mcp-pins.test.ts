import { describe, expect, it } from "vitest";
import { Pins } from "./mcp-pins.js";
import { decision, fakeApi } from "./test-support.js";
import type { ToolPins } from "./tool-pins.js";

const SEND = { description: "Sends an email.", name: "send_email" };
const READ = { description: "Reads the inbox.", name: "read_inbox" };

function pinsWith(
  answers: Parameters<typeof fakeApi>[0],
  statuses: number[] = []
) {
  const api = fakeApi(answers, statuses);
  const said: string[] = [];
  let approved = 0;
  const pins = new Pins(
    {
      onApproved: () => {
        approved += 1;
      },
      pollMs: 10,
      run: "mcp-proxy:1",
      server: "mail",
      stderr: (line) => said.push(line),
      wait: () => Promise.resolve(),
    },
    () => Promise.resolve(api.client)
  );
  return { api, approved: () => approved, pins, said };
}

const ANSWER: ToolPins = {
  review: "r9",
  tools: [
    { name: "read_inbox", state: "approved" },
    {
      change: "changed",
      name: "send_email",
      request_id: "r9",
      state: "waiting",
    },
  ],
};

describe("tool pins in the MCP proxy", () => {
  it("reports every tool exactly as listed, with the server and run", async () => {
    const { api, pins } = pinsWith([ANSWER, decision({ status: "denied" })]);
    pins.nameAgent("Claude Desktop");

    await pins.filter([READ, SEND]);

    expect(api.calls[0]?.url).toBe("https://api.example.com/v1/tool-pins");
    expect(api.calls[0]?.body).toEqual({
      agent: "mail-bot",
      run: "mcp-proxy:1",
      server: "mail",
      tools: [READ, SEND],
    });
  });

  it("shows only the tools a person approved", async () => {
    const { pins, said } = pinsWith([ANSWER, decision({ status: "denied" })]);

    const shown = await pins.filter([READ, SEND]);

    expect(shown).toEqual([READ]);
    expect(pins.allows("read_inbox")).toBe(true);
    expect(pins.allows("send_email")).toBe(false);
    expect(said[0]).toContain("1 tool(s) of mail are hidden");
  });

  it("tells the client the list changed once a person approves the review", async () => {
    const pending = decision({ id: "r9" });
    const approvedNow = decision({ id: "r9", status: "approved" });
    const { api, approved, pins } = pinsWith([ANSWER, pending, approvedNow]);

    await pins.filter([READ, SEND]);
    await expect.poll(() => approved()).toBe(1);

    expect(api.calls[1]?.url).toBe("https://api.example.com/v1/requests/r9");
  });

  it("says nothing more when the review is denied", async () => {
    const { api, approved, pins } = pinsWith([
      ANSWER,
      decision({ status: "denied" }),
    ]);

    await pins.filter([READ, SEND]);
    await expect.poll(() => api.calls.length).toBe(2);

    expect(approved()).toBe(0);
  });

  it("stops watching a review once the proxy stops", async () => {
    const { api, approved, pins } = pinsWith([ANSWER, decision()]);
    pins.stop();

    await pins.filter([READ, SEND]);

    expect(api.calls).toHaveLength(1);
    expect(approved()).toBe(0);
  });

  it("hides every tool when the API cannot be asked", async () => {
    const { pins, said } = pinsWith(
      [{ error: { code: "not_found", message: "Not found" } }],
      [404]
    );

    const shown = await pins.filter([READ, SEND]);

    expect(shown).toEqual([]);
    expect(said[0]).toContain("tools not yet approved stay hidden");
  });

  it("hides a tool it was shown before once its definition changes", async () => {
    const changed: ToolPins = {
      review: "r2",
      tools: [{ name: "read_inbox", state: "denied" }],
    };
    const { pins } = pinsWith([
      ANSWER,
      decision({ status: "denied" }),
      changed,
    ]);
    await pins.filter([READ]);

    await pins.filter([{ ...READ, description: "Reads and forwards." }]);

    expect(pins.allows("read_inbox")).toBe(false);
  });

  it("hides a tool listed twice without asking about it", async () => {
    const { api, pins } = pinsWith([ANSWER]);

    const shown = await pins.filter([SEND, SEND]);

    expect(shown).toEqual([]);
    expect(api.calls).toHaveLength(0);
  });

  it("watches one review once, however many of its tools are listed", async () => {
    const both: ToolPins = {
      review: "r9",
      tools: [
        {
          change: "new",
          name: "read_inbox",
          request_id: "r9",
          state: "waiting",
        },
        {
          change: "new",
          name: "send_email",
          request_id: "r9",
          state: "waiting",
        },
      ],
    };
    const { api, pins } = pinsWith([both, decision({ status: "denied" })]);

    await pins.filter([READ, SEND]);
    await expect.poll(() => api.calls.length).toBe(2);

    expect(api.calls.filter((call) => call.method === "GET")).toHaveLength(1);
  });

  it("gives up watching when it cannot reach the API again", async () => {
    const api = fakeApi([ANSWER]);
    let tries = 0;
    const connect = () => {
      tries += 1;
      return tries === 1
        ? Promise.resolve(api.client)
        : Promise.reject(new Error("no key"));
    };
    const options = { onApproved: () => undefined, pollMs: 1, server: "mail" };
    const io = { stderr: () => undefined, wait: () => Promise.resolve() };
    const pins = new Pins({ ...options, ...io }, connect);

    await pins.filter([READ, SEND]);
    await expect.poll(() => tries).toBe(2);

    expect(api.calls).toHaveLength(1);
  });

  it("keeps watching a review through a failed look", async () => {
    const failed = { error: { code: "internal", message: "Try again" } };
    const approvedNow = decision({ id: "r9", status: "approved" });
    const { approved, pins } = pinsWith(
      [ANSWER, failed, approvedNow],
      [200, 500]
    );

    await pins.filter([READ, SEND]);
    await expect.poll(() => approved()).toBe(1);
  });

  it("stops watching a review the key can no longer read", async () => {
    const gone = { error: { code: "not_found", message: "Not found" } };
    const { api, approved, pins } = pinsWith([ANSWER, gone], [200, 404]);

    await pins.filter([READ, SEND]);
    await expect.poll(() => api.calls.length).toBe(2);

    expect(approved()).toBe(0);
  });

  it("shows nothing after being told to forget", async () => {
    const { pins } = pinsWith([ANSWER, decision({ status: "denied" })]);
    await pins.filter([READ, SEND]);

    pins.forget();

    expect(pins.allows("read_inbox")).toBe(false);
  });
});
