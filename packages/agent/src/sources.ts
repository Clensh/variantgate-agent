/**
 * Records what an agent read before it asks, so the person deciding sees
 * that an email or a web page came just before a request to move money.
 *
 * Every input but the person's own instruction counts as untrusted unless
 * your code vouches for it with `{ trusted: true }`. Untrusted input only
 * ever makes a request more cautious: no `allow` rule approves it on its own.
 */

import {
  clip,
  fewest,
  MAX_EXCERPT_LENGTH,
  MAX_LABEL_LENGTH,
  withinBytes,
} from "./source-limits.js";
import type { Source, SourceKind } from "./types.js";

/** The label used when the one given is blank. */
const FALLBACK_LABELS: Record<SourceKind, string> = {
  agent: "Another agent",
  chat: "A chat message",
  document: "A document",
  email: "An email",
  other: "Another input",
  ticket: "A ticket",
  tool: "A tool's output",
  user: "The person's instruction",
  web: "A web page",
};

export interface SourceOptions {
  /**
   * Vouch for this input. Only for text that neither an outsider nor a
   * model could have written, such as a row your own code looked up.
   */
  trusted?: boolean;
}

/**
 * The inputs an agent read, in the order it read them. Each method takes
 * a label saying which input and, optionally, the part of its text that led
 * to the request. `list()` gives what `ask` takes as `sources`.
 */
export class Sources {
  private readonly read: Source[] = [];

  /** Records any input. Labels and excerpts too long are cut short. */
  add(
    kind: SourceKind,
    label: string,
    text?: string,
    options: SourceOptions = {}
  ): this {
    const trusted = options.trusted ?? kind === "user";
    const excerpt = text === undefined ? "" : clip(text, MAX_EXCERPT_LENGTH);
    this.read.push({
      kind,
      label: clip(label, MAX_LABEL_LENGTH) || FALLBACK_LABELS[kind],
      trust: trusted ? "trusted" : "untrusted",
      ...(excerpt ? { excerpt } : {}),
    });
    return this;
  }

  /** The person's own instruction. Trusted unless you say otherwise. */
  user(
    text: string,
    label = FALLBACK_LABELS.user,
    options: SourceOptions = {}
  ): this {
    return this.add("user", label, text, options);
  }

  email(label: string, text?: string, options?: SourceOptions): this {
    return this.add("email", label, text, options);
  }

  /** A web page or search result, labelled with its address. */
  web(url: string, text?: string, options?: SourceOptions): this {
    return this.add("web", url, text, options);
  }

  document(name: string, text?: string, options?: SourceOptions): this {
    return this.add("document", name, text, options);
  }

  ticket(label: string, text?: string, options?: SourceOptions): this {
    return this.add("ticket", label, text, options);
  }

  /** A chat message from someone other than the person. */
  chat(label: string, text?: string, options?: SourceOptions): this {
    return this.add("chat", label, text, options);
  }

  /** What another tool returned, labelled with the tool's name. */
  tool(name: string, output?: string, options?: SourceOptions): this {
    return this.add("tool", name, output, options);
  }

  /** A message from another agent. */
  agent(name: string, text?: string, options?: SourceOptions): this {
    return this.add("agent", name, text, options);
  }

  other(label: string, text?: string, options?: SourceOptions): this {
    return this.add("other", label, text, options);
  }

  /**
   * The inputs to send, fitted to what the API takes (see the README):
   * at most `MAX_SOURCES` entries, the untrusted text and the person's own
   * words kept first, and all excerpts together at most `MAX_EXCERPT_BYTES`.
   */
  list(): Source[] {
    return withinBytes(fewest(this.read.map((source) => ({ ...source }))));
  }
}
