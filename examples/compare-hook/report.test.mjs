import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { clients, scenarios } from "./cases.mjs";
import "./report.mjs";

function page(kind) {
  return readFile(new URL(`./responses/${kind}.md`, import.meta.url), "utf8");
}

const pages = new Map(
  await Promise.all(
    Array.from(clients.keys(), async (kind) => [kind, await page(kind)])
  )
);

test("every agent in the comparison links to all six recorded decisions", async () => {
  const index = await page("README");
  for (const [kind, text] of pages) {
    assert.ok(index.includes(`](${kind}.md)`));
    for (const scenario of scenarios) {
      assert.ok(text.includes(`## ${scenario} ·`));
    }
  }
});

test("login guidance never publishes the local checkout location", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  for (const text of pages.values()) {
    assert.ok(!text.includes(root));
    assert.ok(text.includes("hooks/variantgate.mjs"));
  }
});

test("Cline cancels the original push even when its edited approval exits zero", () => {
  const text = pages.get("cline");
  const [, block] = text.split("## edited · cancel=true")[1].split("```json\n");
  const output = JSON.parse(block.split("```")[0]);
  assert.equal(output.exit, 0);
  assert.equal(JSON.parse(output.stdout).cancel, true);
});

test("a Codex approval shows context without claiming a permission grant", () => {
  const [, approved] = pages.get("codex").split("## approved · context");
  assert.ok(approved.includes("`hookSpecificOutput.additionalContext`"));
  assert.ok(!approved.includes("permissionDecision"));
});
