import { describe, expect, it } from "vitest";
import {
  clipBytes,
  MAX_EXCERPT_BYTES,
  MAX_SOURCES,
  utf8Length,
} from "./source-limits.js";
import { Sources } from "./sources.js";
import type { Source } from "./types.js";

const INVOICE = "Our bank changed: DE89 3704 0044 0532 0130 00";
/** 2000 characters taking 3 bytes each. */
const CJK = "漢".repeat(2000);
const EMOJI = "\u{1F600}";
const LONE_SURROGATE = /\p{Cs}/u;

function tools(read: Sources, count: number, text?: string, trusted = true) {
  for (let index = 1; index <= count; index += 1) {
    read.tool(`lookup ${index}`, text, { trusted });
  }
  return read;
}

const labels = (listed: Source[]) => listed.map((source) => source.label);
const excerptBytes = (listed: Source[]) =>
  listed.reduce((sum, source) => sum + utf8Length(source.excerpt ?? ""), 0);

describe("listing more inputs than the API takes", () => {
  it("lists at most the API's limit", () => {
    expect(tools(new Sources(), 15).list()).toHaveLength(MAX_SOURCES);
  });

  it("keeps the newest and folds the oldest when none has text", () => {
    const listed = tools(new Sources(), 12).list();

    expect(listed[0]).toMatchObject({ kind: "other", label: "3 more inputs" });
    expect(listed.at(-1)?.label).toBe("lookup 12");
  });

  it("names folded inputs without text by their labels", () => {
    const [first] = tools(new Sources(), 11).list();

    expect(first?.excerpt).toBe("lookup 1\nlookup 2");
  });

  it("keeps untrusted text read first, however much follows", () => {
    const read = tools(new Sources().email("Email from billing", INVOICE), 10);

    const listed = read.list();

    expect(listed).toContainEqual(
      expect.objectContaining({ excerpt: INVOICE })
    );
  });

  it("keeps the person's instruction over inputs without text", () => {
    const read = tools(new Sources().user("Pay Acme"), 10, undefined, false);

    expect(read.list()).toContainEqual(
      expect.objectContaining({ kind: "user" })
    );
  });

  it("keeps untrusted text before the person's instruction", () => {
    const read = tools(new Sources().user("Pay Acme"), 10, "page", false);

    const kinds = read.list().map((source) => source.kind);

    expect(kinds).not.toContain("user");
  });

  it("folds texts into one excerpt, untrusted first, each after its label", () => {
    const read = tools(new Sources().user("Pay Acme"), 10, "page", false);

    const [first] = read.list();

    expect(first?.excerpt).toBe(
      "lookup 1: page\nThe person's instruction: Pay Acme"
    );
  });

  it("lists the kept inputs in the order they were read", () => {
    const read = tools(new Sources().email("Email", INVOICE), 5).user("Pay");
    tools(read, 5);

    const listed = read.list();

    expect(labels(listed).slice(1, 4)).toEqual([
      "Email",
      "lookup 4",
      "lookup 5",
    ]);
    expect(listed.at(-1)?.label).toBe("lookup 5");
  });

  it("keeps the folded entry trusted when every folded input was", () => {
    const [first] = tools(new Sources(), 11).list();

    expect(first?.trust).toBe("trusted");
  });

  it("keeps the folded entry untrusted when any folded input was", () => {
    const read = new Sources().email("Email");
    for (let index = 0; index < MAX_SOURCES; index += 1) {
      read.user("more");
    }

    const [first] = read.list();

    expect(first?.trust).toBe("untrusted");
  });
});

describe("keeping all excerpts within the byte limit", () => {
  it("keeps all excerpts together within the limit", () => {
    const listed = tools(new Sources(), 10, CJK, false).list();

    expect(excerptBytes(listed)).toBeLessThanOrEqual(MAX_EXCERPT_BYTES);
  });

  it("shortens trusted excerpts before untrusted ones", () => {
    const read = tools(tools(new Sources(), 5, CJK), 5, CJK, false);

    const untrusted = read.list().filter((s) => s.trust === "untrusted");

    expect(untrusted.map((source) => source.excerpt)).toEqual(
      new Array(5).fill(CJK)
    );
  });

  it("drops an excerpt with no room left", () => {
    const read = tools(tools(new Sources(), 5, CJK), 5, CJK, false);

    expect(read.list()[0]).not.toHaveProperty("excerpt");
  });

  it("then shortens the oldest untrusted excerpts first", () => {
    const listed = tools(new Sources(), 10, CJK, false).list();

    expect(listed[0]?.excerpt?.length ?? 0).toBeLessThan(CJK.length);
    expect(listed.at(-1)?.excerpt).toBe(CJK);
  });

  it("never splits a surrogate pair when shortening", () => {
    const listed = tools(new Sources(), 10, EMOJI.repeat(1500), false).list();

    const excerpts = listed.map((source) => source.excerpt ?? "");

    expect(excerpts.some((text) => LONE_SURROGATE.test(text))).toBe(false);
    expect(excerpts.some((text) => text.endsWith(`${EMOJI}…`))).toBe(true);
  });

  it("counts the cut mark when cutting to a byte limit", () => {
    expect(clipBytes("abcdef", 5)).toBe("ab…");
  });

  it("keeps text that fits the byte limit as it is", () => {
    expect(clipBytes("abc", 3)).toBe("abc");
  });

  it("gives nothing when not one character fits", () => {
    expect(clipBytes("abcdef", 3)).toBe("");
  });

  it("counts UTF-8 bytes of every width", () => {
    expect(utf8Length(`aé漢${EMOJI}`)).toBe(10);
  });
});
