import { describe, expect, it } from "vitest";
import { clip, MAX_EXCERPT_LENGTH, MAX_LABEL_LENGTH } from "./source-limits.js";
import { Sources } from "./sources.js";
import { decision, fakeApi } from "./test-support.js";

const INVOICE = "Our bank changed: DE89 3704 0044 0532 0130 00";
const EMOJI = "\u{1F600}";

describe("recording what the agent read", () => {
  it("lists inputs in the order they were read", () => {
    const read = new Sources().user("Pay the Acme invoice").email("Email", "x");

    expect(read.list().map((source) => source.kind)).toEqual(["user", "email"]);
  });

  it("trusts the person's own instruction", () => {
    const [source] = new Sources().user("Pay the Acme invoice").list();

    expect(source).toEqual({
      excerpt: "Pay the Acme invoice",
      kind: "user",
      label: "The person's instruction",
      trust: "trusted",
    });
  });

  it("marks every other kind untrusted by default", () => {
    const read = new Sources()
      .email("Email from billing@acme.com", INVOICE)
      .web("https://acme.example/pay")
      .document("invoice.pdf")
      .ticket("Ticket 42")
      .chat("Bob in chat")
      .tool("search")
      .agent("planner")
      .other("clipboard");

    const trust = new Set(read.list().map((source) => source.trust));

    expect([...trust]).toEqual(["untrusted"]);
  });

  it("trusts an input only when the code vouches for it", () => {
    const [source] = new Sources()
      .tool("orders.lookup", "order 1182", { trusted: true })
      .list();

    expect(source?.trust).toBe("trusted");
  });

  it("lets the code mark the person's instruction untrusted", () => {
    const [source] = new Sources()
      .user("forwarded text", "Pasted by Ana", { trusted: false })
      .list();

    expect(source).toMatchObject({
      label: "Pasted by Ana",
      trust: "untrusted",
    });
  });

  it("leaves out an excerpt that is missing or blank", () => {
    const read = new Sources().web("https://a.example").email("Email", "  ");

    expect(read.list().some((source) => "excerpt" in source)).toBe(false);
  });

  it("names an input by its kind when the label is blank", () => {
    const [source] = new Sources().email("   ", INVOICE).list();

    expect(source?.label).toBe("An email");
  });
});

describe("keeping within what the API takes", () => {
  it("cuts a long excerpt to the API's limit, marking the cut", () => {
    const [source] = new Sources().web("p", "a".repeat(5000)).list();

    expect(Array.from(source?.excerpt ?? "")).toHaveLength(MAX_EXCERPT_LENGTH);
    expect(source?.excerpt?.endsWith("…")).toBe(true);
  });

  it("cuts a long label to the API's limit", () => {
    const [source] = new Sources().web("b".repeat(500)).list();

    expect(Array.from(source?.label ?? "")).toHaveLength(MAX_LABEL_LENGTH);
  });

  it("never splits a surrogate pair when cutting", () => {
    const cut = clip(EMOJI.repeat(10), 4);

    expect(cut).toBe(`${EMOJI.repeat(3)}…`);
  });

  it("replaces a lone surrogate the API could not read", () => {
    expect(clip("a\uD800b", 10)).toBe("a�b");
  });

  it("keeps text that fits as it is, trimmed", () => {
    expect(clip("  Pay it  ", 10)).toBe("Pay it");
  });
});

describe("asking with sources", () => {
  it("sends the inputs with the request", async () => {
    const api = fakeApi([decision()]);
    const sources = new Sources().email("Email", INVOICE).list();

    await api.client.ask({ action: "pay", sources, summary: "Pay Acme" });

    expect(api.calls[0]?.body?.sources).toEqual(sources);
  });

  it("gives each caller its own copy of the list", () => {
    const read = new Sources().user("Pay it");

    const [first] = read.list();
    Object.assign(first ?? {}, { label: "changed" });

    expect(read.list()[0]?.label).toBe("The person's instruction");
  });
});
