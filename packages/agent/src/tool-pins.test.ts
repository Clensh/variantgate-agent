import { describe, expect, it } from "vitest";
import {
  batches,
  isNamedTool,
  MAX_DEFINITION_BYTES,
  MAX_REPORT_TOOLS,
} from "./tool-pins.js";

describe("tool reports", () => {
  it("reads only objects with a usable name as tools", () => {
    expect(isNamedTool({ name: "send" })).toBe(true);
    expect(isNamedTool({ name: "" })).toBe(false);
    expect(isNamedTool({ name: "x".repeat(201) })).toBe(false);
    expect(isNamedTool(["send"])).toBe(false);
    expect(isNamedTool(null)).toBe(false);
  });

  it("keeps a tool listed twice out of every report", () => {
    const split = batches([{ name: "a" }, { name: "a" }, { name: "b" }]);

    expect(split.refused).toEqual(["a"]);
    expect(split.batches).toEqual([[{ name: "b" }]]);
  });

  it("keeps a definition too large for the API out of every report", () => {
    const big = { description: "x".repeat(MAX_DEFINITION_BYTES), name: "big" };

    expect(batches([big]).refused).toEqual(["big"]);
  });

  it("splits a long list into reports the API takes", () => {
    const tools = Array.from({ length: MAX_REPORT_TOOLS + 1 }, (_, i) => ({
      name: `t${i}`,
    }));

    const split = batches(tools);

    expect(split.batches.map((batch) => batch.length)).toEqual([
      MAX_REPORT_TOOLS,
      1,
    ]);
  });

  it("splits reports that would be too large to send", () => {
    const tool = (name: string) => ({ description: "x".repeat(30_000), name });
    const tools = Array.from({ length: 31 }, (_, i) => tool(`t${i}`));

    expect(batches(tools).batches.map((batch) => batch.length)).toEqual([
      30, 1,
    ]);
  });
});
