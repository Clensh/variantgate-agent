import { describe, expect, it } from "vitest";
import { CALL, holding, PING, proxy, REFUSED } from "./test-mcp-pipe.js";

describe("the MCP proxy, at its limits", () => {
  it("stops when the server stops, with the server's exit code", async () => {
    const run = proxy(() => Promise.resolve(REFUSED));

    run.exit(7);

    expect(await run.done).toBe(7);
  });

  it("refuses a second call with the id of one still waiting", async () => {
    const held = holding();
    const run = proxy(held.rule);
    run.client.push(JSON.stringify(CALL));

    run.client.push(JSON.stringify(CALL));
    const answer = JSON.parse(await run.sent.next());

    expect(answer).toMatchObject({ error: { code: -32_600 }, id: 1 });
  });

  it("refuses a message nested deeper than any tool call", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }));
    const deep = `${"[".repeat(100)}1${"]".repeat(100)}`;

    run.client.push(
      `{"jsonrpc":"2.0","id":1,"method":"ping","params":{"x":${deep}}}`
    );
    run.client.push(PING);

    expect(JSON.parse(await run.sent.next()).error.code).toBe(-32_600);
    expect(await run.written.next()).toBe(PING);
  });
});
