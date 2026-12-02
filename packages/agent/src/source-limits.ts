/**
 * Fits a list of inputs into what the API takes: at most `MAX_SOURCES`
 * entries, and excerpts small enough that the request stays well inside the
 * API's body limit. What is kept is chosen so the person deciding still sees
 * the untrusted text that could have steered the agent, and the person's own
 * words it can be compared with.
 */

import type { Source } from "./types.js";

/** The most inputs one request may list. */
export const MAX_SOURCES = 10;
/** The longest label the API takes, in characters. */
export const MAX_LABEL_LENGTH = 200;
/** The longest excerpt the API takes, in characters. */
export const MAX_EXCERPT_LENGTH = 2000;
/** The most UTF-8 bytes all excerpts of one request take together. */
export const MAX_EXCERPT_BYTES = 32_000;

const CUT_MARK = "…";
const CUT_MARK_BYTES = 3;
// A lone half of a surrogate pair is not text the API can read.
const LONE_SURROGATE = /\p{Cs}/gu;

/**
 * Trims `text` and cuts it to at most `max` characters, counted as the API
 * counts them (code points), so a surrogate pair is never split. Cut text
 * ends in "…".
 */
export function clip(text: string, max: number): string {
  const points = Array.from(text.replace(LONE_SURROGATE, "�").trim());
  if (points.length <= max) {
    return points.join("");
  }
  return `${points
    .slice(0, max - 1)
    .join("")
    .trimEnd()}${CUT_MARK}`;
}

function pointBytes(point: string): number {
  const code = point.codePointAt(0) ?? 0;
  if (code < 0x80) {
    return 1;
  }
  if (code < 0x8_00) {
    return 2;
  }
  return code < 0x1_00_00 ? 3 : 4;
}

/** The length of `text` in UTF-8 bytes. */
export function utf8Length(text: string): number {
  let total = 0;
  for (const point of text) {
    total += pointBytes(point);
  }
  return total;
}

/**
 * Cuts `text` to at most `maxBytes` UTF-8 bytes, never inside a surrogate
 * pair, ending in "…". Empty when not even one character fits.
 */
export function clipBytes(text: string, maxBytes: number): string {
  if (utf8Length(text) <= maxBytes) {
    return text;
  }
  let kept = "";
  let used = CUT_MARK_BYTES;
  for (const point of text) {
    used += pointBytes(point);
    if (used > maxBytes) {
      break;
    }
    kept += point;
  }
  const trimmed = kept.trimEnd();
  return trimmed ? `${trimmed}${CUT_MARK}` : "";
}

const untrusted = (source: Source): boolean => source.trust === "untrusted";

/** Lower is kept first: untrusted text, then trusted text, then labels. */
function keepRank(source: Source): number {
  if (!source.excerpt) {
    return 2;
  }
  return untrusted(source) ? 0 : 1;
}

/** One entry standing for `folded`: their texts, untrusted first. */
function foldedEntry(folded: Source[]): Source {
  const ordered = [
    ...folded.filter(untrusted),
    ...folded.filter((source) => !untrusted(source)),
  ];
  const text = ordered
    .map(({ excerpt, label }) => (excerpt ? `${label}: ${excerpt}` : label))
    .join("\n");
  return {
    excerpt: clip(text, MAX_EXCERPT_LENGTH),
    kind: "other",
    label: `${folded.length} more inputs`,
    trust: folded.some(untrusted) ? "untrusted" : "trusted",
  };
}

/**
 * At most `MAX_SOURCES` entries. With more, `MAX_SOURCES - 1` are kept as
 * they are, in the order read: untrusted inputs with text first, then
 * trusted ones with text, then the rest, newest first within each. The
 * others become one entry first in the list.
 */
export function fewest(sources: Source[]): Source[] {
  if (sources.length <= MAX_SOURCES) {
    return sources;
  }
  const byPriority = sources
    .map((source, at) => ({ at, source }))
    .sort((a, b) => keepRank(a.source) - keepRank(b.source) || b.at - a.at);
  const kept = new Set(
    byPriority.slice(0, MAX_SOURCES - 1).map(({ at }) => at)
  );
  const folded = sources.filter((_, at) => !kept.has(at));
  return [foldedEntry(folded), ...sources.filter((_, at) => kept.has(at))];
}

/** The order excerpts are shortened in: trusted, then untrusted, oldest first. */
function cutOrder(sources: Source[]): number[] {
  const indexes = sources.map((_, at) => at);
  return [
    ...indexes.filter((at) => !untrusted(sources[at] as Source)),
    ...indexes.filter((at) => untrusted(sources[at] as Source)),
  ];
}

/** Shortens excerpts until together they take at most `MAX_EXCERPT_BYTES`. */
export function withinBytes(sources: Source[]): Source[] {
  const total = sources.reduce(
    (sum, s) => sum + utf8Length(s.excerpt ?? ""),
    0
  );
  let excess = total - MAX_EXCERPT_BYTES;
  const fitted = [...sources];
  for (const at of cutOrder(sources)) {
    const { excerpt, ...rest } = fitted[at] as Source;
    if (excess <= 0 || !excerpt) {
      continue;
    }
    const before = utf8Length(excerpt);
    const cut = clipBytes(excerpt, Math.max(0, before - excess));
    excess -= before - utf8Length(cut);
    fitted[at] = cut ? { ...rest, excerpt: cut } : rest;
  }
  return fitted;
}
