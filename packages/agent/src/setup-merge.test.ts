import { describe, expect, it } from "vitest";
import { addJsonHook } from "./setup-json.js";
import { addTomlHook } from "./setup-toml.js";

const GROUP = { matcher: "Bash" };
const SPEC = {
  command: "variantgate hook codex",
  npx: false,
  timeout: 180,
  windows: false,
};
const add = (text: string | undefined) =>
  addJsonHook(text, "PreToolUse", GROUP, () => undefined);
const addCodex = (text: string) => addTomlHook(text, SPEC);

describe("adding the hook to JSON settings", () => {
  it("treats an empty file as empty settings", () => {
    expect(add("  \n")).toEqual({
      text: `${JSON.stringify({ hooks: { PreToolUse: [GROUP] } }, null, 2)}\n`,
    });
  });

  it("refuses settings with comments rather than dropping them", () => {
    expect(add('{ // mine\n "a": 1 }')).toEqual({
      refused: "it is not plain JSON (it may hold comments)",
    });
  });

  it("refuses a file that holds something other than an object", () => {
    expect(add("[1]")).toEqual({ refused: "it does not hold a JSON object" });
  });

  it("refuses hooks that are not an object", () => {
    expect(add('{ "hooks": [] }')).toEqual({
      refused: 'its "hooks" is not an object',
    });
  });

  it("refuses an event that is not a list", () => {
    expect(add('{ "hooks": { "PreToolUse": {} } }')).toEqual({
      refused: 'its "hooks.PreToolUse" is not a list',
    });
  });
});

describe("adding the hook to Codex's config.toml", () => {
  it("leaves no blank line at the top of a new file", () => {
    const added = addTomlHook(undefined, SPEC);

    expect("text" in added && added.text.startsWith("# Added by")).toBe(true);
  });

  it("keeps a file that ends in a newline as it was before the hook", () => {
    const added = addCodex('model = "x"\n');

    expect(
      "text" in added && added.text.startsWith('model = "x"\n\n# Added')
    ).toBe(true);
  });

  it("finds a hook that is there already", () => {
    const entry = `[[hooks.PreToolUse]] # shell
matcher = "^Bash$"
[[hooks.PreToolUse.hooks]]
command = 'variantgate hook codex' # ours`;

    expect(addCodex(entry)).toEqual({
      note: expect.stringContaining('onFailure = "block"'),
      present: true,
    });
  });

  it("does not count the hook for another event or tool", () => {
    const entry = (event: string, matcher: string) =>
      `[[hooks.${event}]]\nmatcher = "${matcher}"\n[[hooks.${event}.hooks]]\ncommand = "variantgate hook codex"\n`;

    expect(addCodex(entry("PostToolUse", "^Bash$"))).toHaveProperty("text");
    expect(addCodex(entry("PreToolUse", "^apply_patch$"))).toHaveProperty(
      "text"
    );
  });

  it("does not count the hook once another table has begun", () => {
    const text =
      '[[hooks.PreToolUse]]\n[profiles.x]\n[[hooks.PreToolUse.hooks]]\ncommand = "variantgate hook codex"\n';

    expect(addCodex(text)).toHaveProperty("text");
  });

  it.each([
    "hooks = { PreToolUse = [] }",
    "hooks.PreToolUse = []",
    "[hooks]\nPreToolUse = []",
    '[hooks.PreToolUse]\nmatcher = "x"',
    '"hooks" = {}',
  ])("refuses hooks written another way: %s", (text) => {
    expect(addCodex(text)).toHaveProperty("refused");
  });

  it("adds beside hooks of its own kind", () => {
    const added = addCodex('[[hooks.PreToolUse]]\nmatcher = "^Edit$"\n');

    expect(added).toHaveProperty("text");
  });
});
