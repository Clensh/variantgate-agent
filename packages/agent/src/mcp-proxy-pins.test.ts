import { describe, expect, it } from "vitest";
import { NOT_SHOWN } from "./mcp-list.js";
import type { PinCheck } from "./mcp-pins.js";
import { CALL, proxy } from "./test-mcp-pipe.js";

const LIST = '{"jsonrpc":"2.0","id":7,"method":"tools/list"}';
const TOOLS = [{ name: "get_me" }, { name: "delete_repository" }];

let forgotten = 0;

/** Pins that show only `get_me`. */
const ONLY_GET_ME: PinCheck = {
  allows: (tool) => tool === "get_me",
  filter: (tools) =>
    Promise.resolve(
      tools.filter((tool) => (tool as { name: string }).name === "get_me")
    ),
  forget: () => {
    forgotten += 1;
  },
};

function listed(id: number, result: unknown): string {
  return JSON.stringify({ id, jsonrpc: "2.0", result });
}

describe("the MCP proxy with pinned tools", () => {
  it("answers tools/list with only the tools a person approved", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }), ONLY_GET_ME);

    run.client.push(LIST);
    await run.written.next();
    run.server.push(listed(7, { nextCursor: "c2", tools: TOOLS }));

    expect(JSON.parse(await run.sent.next())).toEqual({
      id: 7,
      jsonrpc: "2.0",
      result: { nextCursor: "c2", tools: [{ name: "get_me" }] },
    });
  });

  it("refuses a call to a hidden tool without asking or running it", async () => {
    const asked: string[] = [];
    const run = proxy(() => {
      asked.push("asked");
      return Promise.resolve({ pass: true });
    }, ONLY_GET_ME);

    run.client.push(JSON.stringify(CALL));
    const answer = JSON.parse(await run.sent.next());
    run.client.close();
    await run.done;

    expect(answer.result).toEqual({
      content: [{ text: NOT_SHOWN, type: "text" }],
      isError: true,
    });
    expect(asked).toEqual([]);
    expect(run.written.lines).toEqual([]);
  });

  it("passes answers to other requests as they are", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }), ONLY_GET_ME);

    run.client.push(LIST);
    await run.written.next();
    run.server.push(listed(8, { tools: TOOLS }));
    run.server.push("not json");
    run.server.push(
      '{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}'
    );
    run.server.push(listed(7, { other: true }));

    expect(await run.sent.next()).toBe(listed(8, { tools: TOOLS }));
    expect(await run.sent.next()).toBe("not json");
    expect(await run.sent.next()).toContain("list_changed");
    expect(await run.sent.next()).toBe(listed(7, { other: true }));
  });

  it("passes the server's lines as they are while no list is asked for", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }), ONLY_GET_ME);

    run.server.push(listed(7, { tools: TOOLS }));

    expect(await run.sent.next()).toBe(listed(7, { tools: TOOLS }));
  });

  it("hides every tool once the server says its list changed", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }), ONLY_GET_ME);
    const before = forgotten;

    run.server.push(
      '{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}'
    );
    await run.sent.next();

    expect(forgotten).toBe(before + 1);
  });

  it("tells the client the tool list can change, keeping the server's capabilities", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }), ONLY_GET_ME);
    run.client.push(
      '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{}}'
    );
    await run.written.next();

    run.server.push(listed(0, { capabilities: { logging: {}, tools: {} } }));

    expect(JSON.parse(await run.sent.next()).result.capabilities).toEqual({
      logging: {},
      tools: { listChanged: true },
    });
  });

  it("adds tool capabilities to an initialize result that has none", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }), ONLY_GET_ME);
    run.client.push(
      '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{}}'
    );
    await run.written.next();

    run.server.push(listed(0, { protocolVersion: "2025-06-18" }));

    expect(JSON.parse(await run.sent.next()).result.capabilities).toEqual({
      tools: { listChanged: true },
    });
  });

  it("passes a server line that is not an object, or an error, as it is", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }), ONLY_GET_ME);
    run.client.push(LIST);
    await run.written.next();

    run.server.push("[1]");
    run.server.push(
      '{"jsonrpc":"2.0","id":7,"error":{"code":1,"message":"x"}}'
    );

    expect(await run.sent.next()).toBe("[1]");
    expect(await run.sent.next()).toContain('"error"');
  });

  it("leaves a list sent as a notification alone", async () => {
    const run = proxy(() => Promise.resolve({ pass: true }), ONLY_GET_ME);
    run.client.push('{"jsonrpc":"2.0","method":"tools/list"}');
    await run.written.next();

    run.server.push(listed(7, { tools: TOOLS }));

    expect(await run.sent.next()).toBe(listed(7, { tools: TOOLS }));
  });
});
