/** Stand-ins for the MCP proxy's tests: a stream of lines, and the proxy between a scripted client and server. */

import type { Ruling } from "./mcp-gate.js";
import type { PinCheck } from "./mcp-pins.js";
import { relay } from "./mcp-proxy.js";

export class Pipe implements AsyncIterable<string> {
  /** Every line pushed, read or not. */
  readonly lines: string[] = [];
  private readonly queue: string[] = [];
  private state: "open" | "closed" = "open";
  private waiting: ((result: IteratorResult<string>) => void) | undefined;

  push(line: string): void {
    this.lines.push(line);
    const { waiting } = this;
    this.waiting = undefined;
    if (waiting) {
      waiting({ done: false, value: line });
    } else {
      this.queue.push(line);
    }
  }

  close(): void {
    this.state = "closed";
    this.waiting?.({ done: true, value: undefined });
    this.waiting = undefined;
  }

  /** The next line, once there is one. */
  async next(): Promise<string> {
    const result = await this.read();
    return result.done ? "" : result.value;
  }

  [Symbol.asyncIterator](): AsyncIterator<string> {
    return { next: () => this.read() };
  }

  private read(): Promise<IteratorResult<string>> {
    const line = this.queue.shift();
    if (line !== undefined) {
      return Promise.resolve({ done: false, value: line });
    }
    if (this.state === "closed") {
      return Promise.resolve({ done: true, value: undefined });
    }
    return new Promise((resolve) => {
      this.waiting = resolve;
    });
  }
}

export const CALL = {
  id: 1,
  jsonrpc: "2.0",
  method: "tools/call",
  params: { arguments: { repo: "shop" }, name: "delete_repository" },
};
export const REFUSED: Ruling = { pass: false, text: "Not approved: denied." };
export const PING = '{"jsonrpc":"2.0","id":3,"method":"ping"}';
export const CANCEL =
  '{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":1}}';

/** A ruling the test gives when it likes, and what the proxy said it wanted. */
export function holding() {
  let release: (ruling: Ruling) => void = () => undefined;
  let wanted: () => boolean = () => true;
  const rule = (stillWanted: () => boolean) => {
    wanted = stillWanted;
    return new Promise<Ruling>((resolve) => {
      release = resolve;
    });
  };
  return { release: (r: Ruling) => release(r), rule, wanted: () => wanted() };
}

/** The proxy between a scripted client and server, with `ruling` for every call. */
export function proxy(
  ruling: (wanted: () => boolean) => Promise<Ruling>,
  pins?: PinCheck
) {
  const client = new Pipe();
  const server = new Pipe();
  const sent = new Pipe();
  const written = new Pipe();
  const named: string[] = [];
  const reports: [string, boolean][] = [];
  let exit: (code: number) => void = () => undefined;
  const exited = new Promise<number>((resolve) => {
    exit = resolve;
  });
  const done = relay(
    client,
    {
      gate: {
        nameAgent: (name) => named.push(name),
        rule: (_tool, _args, wanted) => ruling(wanted ?? (() => true)),
      },
      pins,
      report: (id, failed) => reports.push([id, failed]),
      send: (line) => sent.push(line),
      server: {
        end: () => {
          server.close();
          exit(4);
        },
        exited,
        lines: server,
        stop: () => undefined,
        write: (line) => written.push(line),
      },
    },
    0,
    () => Promise.resolve()
  );
  return { client, done, exit, named, reports, sent, server, written };
}
