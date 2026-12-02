import { describe, expect, it } from "vitest";
import {
  CALL,
  CANCEL,
  holding,
  PING,
  proxy,
  REFUSED,
} from "./test-mcp-pipe.js";

describe("the MCP proxy", () => {
  it("passes other messages to the server and the server's lines to the client", async () => {
    const run = proxy(() => Promise.resolve(REFUSED));

    run.client.push('{"jsonrpc":"2.0","id":0,"method":"tools/list"}');
    run.server.push('{"jsonrpc":"2.0","id":0,"result":{"tools":[]}}');

    expect(await run.written.next()).toBe(
      '{"jsonrpc":"2.0","id":0,"method":"tools/list"}'
    );
    expect(await run.sent.next()).toBe(
      '{"jsonrpc":"2.0","id":0,"result":{"tools":[]}}'
    );
  });

  it("answers a refused call with a tool error and never sends it on", async () => {
    const run = proxy(() => Promise.resolve(REFUSED));

    run.client.push(JSON.stringify(CALL));
    const answer = JSON.parse(await run.sent.next());
    run.client.close();
    await run.done;

    expect(answer).toEqual({
      id: 1,
      jsonrpc: "2.0",
      result: {
        content: [{ text: "Not approved: denied.", type: "text" }],
        isError: true,
      },
    });
    expect(run.written.lines).toEqual([]);
  });

  it("sends an allowed call on exactly as it judged it, a repeated key included", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }));

    run.client.push(
      '{"jsonrpc":"2.0","id":1,"method":"tools/list","method":"tools/call","params":{"name":"x"}}'
    );

    expect(await run.written.next()).toBe(
      '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"x"}}'
    );
  });

  it("refuses a line that is not JSON instead of passing it on", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }));

    run.client.push("{not json");
    const answer = JSON.parse(await run.sent.next());

    expect(answer.error.code).toBe(-32_700);
    expect(run.written.lines).toEqual([]);
  });

  it("refuses a call without a tool name as invalid", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }));

    run.client.push(
      '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{}}'
    );
    const answer = JSON.parse(await run.sent.next());

    expect(answer).toMatchObject({ error: { code: -32_602 }, id: 7 });
  });

  it("refuses a batch instead of judging its calls apart", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }));

    run.client.push(JSON.stringify([CALL]));
    const answer = JSON.parse(await run.sent.next());

    expect(answer.error.message).toBe("Batches are not supported");
    expect(run.written.lines).toEqual([]);
  });

  it("names the agent after the client that connected", async () => {
    const run = proxy(() => Promise.resolve(REFUSED));

    run.client.push(
      '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"clientInfo":{"name":"claude-ai"}}}'
    );
    await run.written.next();

    expect(run.named).toEqual(["claude-ai"]);
  });
});

describe("the MCP proxy, around an approved call", () => {
  it("reports how an approved call went when the server answers it", async () => {
    const run = proxy(() => Promise.resolve({ pass: true, requestId: "r9" }));
    run.client.push(JSON.stringify(CALL));
    await run.written.next();

    run.server.push(
      '{"jsonrpc":"2.0","id":1,"result":{"content":[],"isError":true}}'
    );
    await run.sent.next();

    expect(run.reports).toEqual([["r9", true]]);
  });

  it("does not send on a call the client cancelled while it waited", async () => {
    const held = holding();
    const run = proxy(held.rule);
    run.client.push(JSON.stringify(CALL));
    run.client.push(CANCEL);
    run.client.push(PING);
    await run.written.next();

    const stillWanted = held.wanted();
    held.release({ pass: true });
    run.client.close();
    await run.done;

    expect(stillWanted).toBe(false);
    expect(run.written.lines).toEqual([PING]);
  });

  it("ends the server when the client goes, with the server's exit code", async () => {
    const run = proxy(() => Promise.resolve(REFUSED));

    run.client.close();

    expect(await run.done).toBe(4);
  });

  it("skips blank lines", async () => {
    const run = proxy(() => Promise.resolve(REFUSED));

    run.client.push("   ");
    run.client.push(PING);

    expect(await run.written.next()).toBe(PING);
  });

  it("refuses JSON that is not a message", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }));

    run.client.push("42");
    const answer = JSON.parse(await run.sent.next());

    expect(answer.error.code).toBe(-32_600);
  });

  it("drops a call sent as a notification, which gets no answer", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }));

    run.client.push(
      '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"x"}}'
    );
    run.client.push(PING);

    expect(await run.written.next()).toBe(PING);
    expect(run.sent.lines).toEqual([]);
  });

  it("passes the server's own requests on without reporting them", async () => {
    const run = proxy(() => Promise.resolve({ pass: true, requestId: "r9" }));
    run.client.push(JSON.stringify(CALL));
    await run.written.next();

    run.server.push(
      '{"jsonrpc":"2.0","id":1,"method":"sampling/createMessage"}'
    );
    await run.sent.next();

    expect(run.reports).toEqual([]);
  });
});
