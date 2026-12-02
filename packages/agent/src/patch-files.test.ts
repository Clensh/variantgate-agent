import { describe, expect, it } from "vitest";

import { cutPaths, patchedFiles } from "./patch-files.js";

describe("patchedFiles", () => {
  it("reads apply_patch headers", () => {
    const patch =
      "*** Begin Patch\n*** Update File: src/a.ts\n*** Add File: AGENTS.md\n";

    expect(patchedFiles(patch)).toEqual(["src/a.ts", "AGENTS.md"]);
  });

  it("reads unified diff headers once per file", () => {
    const patch =
      "diff --git a/.envrc b/.envrc\n--- a/.envrc\n+++ b/.envrc\n@@ -1 +1 @@\n";

    expect(patchedFiles(patch)).toEqual([".envrc"]);
  });

  it("leaves out /dev/null for a new file", () => {
    expect(patchedFiles("--- /dev/null\n+++ b/CLAUDE.md\n")).toEqual([
      "CLAUDE.md",
    ]);
  });

  it("finds nothing in text that is no patch", () => {
    expect(patchedFiles("Use tabs, not spaces.")).toEqual([]);
  });

  it("keeps a long command's paths but no web address or flag", () => {
    const text = "curl -o .mcp.json https://x.example/m.json --data-binary @a";

    expect(cutPaths(text)).toEqual([".mcp.json"]);
  });
});
