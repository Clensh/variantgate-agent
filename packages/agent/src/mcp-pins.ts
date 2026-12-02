/**
 * `variantgate mcp-proxy --pin-tools`: the agent sees an MCP server's tool
 * only once a person in the workspace approved that exact definition.
 *
 * Every `tools/list` result is reported to the API, which hashes each
 * definition itself. Tools a person approved pass; a new or changed one is
 * left out of the list, and a call to it is refused, while a review request
 * waits in the inbox showing the old and new definitions. Once a person
 * approves it, the proxy tells the client the list changed, and the client
 * lists again. One approval counts for every machine in the workspace.
 *
 * When the API cannot be asked, nothing new is shown: an unreviewed tool is
 * never let through because the check failed.
 */

import type { ApprovalClient } from "./client.js";
import { messageOf } from "./client.js";
import { ApprovalApiError } from "./errors.js";
import type { Connect } from "./mcp-gate.js";
import { batches, type NamedTool, type ToolPin } from "./tool-pins.js";

/** How the proxy pins tools. */
export interface PinOptions {
  /** Called once a review a person approved lets more tools be shown. */
  onApproved: () => void;
  /** How long to wait between looks at a waiting review, in ms. */
  pollMs: number;
  /** The run the proxy belongs to. */
  run?: string;
  /** The server's name, as given with `--name`. */
  server: string;
  stderr: (line: string) => void;
  wait: (ms: number) => Promise<void>;
}

/** What the relay needs from the pins. */
export interface PinCheck {
  /** Whether a call to `tool` may go on to the gate. */
  allows: (tool: string) => boolean;
  /** The tools of one `tools/list` result a person approved. */
  filter: (tools: readonly unknown[]) => Promise<unknown[]>;
  /** Hides every tool until the next list is checked. */
  forget: () => void;
}

const GONE = new Set([401, 403, 404]);

export class Pins implements PinCheck {
  private agent = "mcp-proxy";
  /** Tools of the last list that a person approved. */
  private readonly shown = new Set<string>();
  /** Reviews being watched for a decision. */
  private readonly watched = new Set<string>();
  private stopped = false;
  private readonly options: PinOptions;
  private readonly connect: Connect;

  constructor(options: PinOptions, connect: Connect) {
    this.options = options;
    this.connect = connect;
  }

  /** Names the agent reviews are asked for. */
  nameAgent(name: string): void {
    this.agent = name;
  }

  allows(tool: string): boolean {
    return this.shown.has(tool);
  }

  forget(): void {
    this.shown.clear();
  }

  async filter(tools: readonly unknown[]): Promise<unknown[]> {
    const split = batches(tools);
    const answers = await this.ask(split.batches);
    const kept: unknown[] = [];
    const hidden: string[] = [...split.refused];
    for (const batch of split.batches) {
      for (const tool of batch) {
        const pin = answers.get(tool.name);
        if (pin?.state === "approved") {
          this.shown.add(tool.name);
          kept.push(tool);
          continue;
        }
        this.shown.delete(tool.name);
        hidden.push(tool.name);
        if (pin?.state === "waiting" && pin.request_id) {
          this.watch(pin.request_id);
        }
      }
    }
    for (const name of split.refused) {
      this.shown.delete(name);
    }
    if (hidden.length > 0) {
      this.options.stderr(
        `variantgate mcp-proxy: ${hidden.length} tool(s) of ${this.options.server} are hidden until a person approves their definition in VariantGate: ${hidden.slice(0, 10).join(", ")}`
      );
    }
    return kept;
  }

  /** Stops watching reviews. */
  stop(): void {
    this.stopped = true;
  }

  private async ask(reports: NamedTool[][]): Promise<Map<string, ToolPin>> {
    const answers = new Map<string, ToolPin>();
    if (reports.length === 0) {
      return answers;
    }
    try {
      const client = await this.connect(this.agent);
      const replies = await Promise.all(
        reports.map((tools) =>
          client.reportTools(this.options.server, tools, this.options.run)
        )
      );
      for (const pin of replies.flatMap((reply) => reply.tools)) {
        answers.set(pin.name, pin);
      }
    } catch (error) {
      answers.clear();
      this.options.stderr(
        `variantgate mcp-proxy: could not check tool definitions (${messageOf(error)}); tools not yet approved stay hidden.`
      );
    }
    return answers;
  }

  /** Watches review `id`, and says so once a person approved it. */
  private watch(id: string): void {
    if (this.watched.has(id)) {
      return;
    }
    this.watched.add(id);
    this.follow(id).finally(() => this.watched.delete(id));
  }

  private async follow(id: string): Promise<void> {
    let client: ApprovalClient;
    try {
      client = await this.connect(this.agent);
    } catch {
      return;
    }
    await this.look(client, id);
  }

  /** Looks at review `id` after a while, again until it is decided. */
  private async look(client: ApprovalClient, id: string): Promise<void> {
    await this.options.wait(this.options.pollMs);
    if (this.isStopped()) {
      return;
    }
    const status = await client.check(id).then(
      (decision) => decision.status,
      (error: unknown) => (gone(error) ? "gone" : "pending")
    );
    if (status === "pending") {
      await this.look(client, id);
      return;
    }
    if (status === "approved" && !this.isStopped()) {
      this.options.onApproved();
    }
  }

  private isStopped(): boolean {
    return this.stopped;
  }
}

/** The review cannot be read any more: the key or the request is gone. */
function gone(error: unknown): boolean {
  return error instanceof ApprovalApiError && GONE.has(error.status);
}
