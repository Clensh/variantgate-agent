import { mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { editsClaudeSettings } from "./claude-self-edit.js";

const home = mkdtempSync(join(tmpdir(), "vg-claude-home-"));
const project = mkdtempSync(join(tmpdir(), "vg-claude-project-"));
const where = { env: {}, home };

function writes(path: string, tool = "Write", cwd = project): boolean {
  return editsClaudeSettings(tool, { file_path: path }, cwd, where);
}

describe("an edit to Claude Code's own settings", () => {
  it("is caught in the user's settings, also with ~", () => {
    expect(writes(join(home, ".claude", "settings.json"))).toBe(true);
    expect(writes("~/.claude/settings.local.json", "Edit")).toBe(true);
  });

  it("is caught in the folder CLAUDE_CONFIG_DIR names", () => {
    const config = join(home, "cfg");
    const env = { CLAUDE_CONFIG_DIR: config };
    const path = join(config, "settings.json");

    expect(
      editsClaudeSettings("Write", { file_path: path }, project, { env, home })
    ).toBe(true);
  });

  it("is caught in a project's .claude folder, also by a relative path", () => {
    expect(writes(".claude/settings.local.json", "MultiEdit")).toBe(true);
    expect(writes(join(project, "app", "..", ".claude", "settings.json"))).toBe(
      true
    );
  });

  it("is caught for ~/.claude.json, managed settings and installed plugins", () => {
    expect(writes(join(home, ".claude.json"))).toBe(true);
    expect(writes("/etc/claude-code/managed-settings.json")).toBe(true);
    expect(writes("/no-such-folder/.claude/settings.json")).toBe(true);
    expect(writes("~/.claude/plugins/cache/variantgate/hooks/hooks.json")).toBe(
      true
    );
  });

  it("is caught through a symlink that leads into the settings folder", () => {
    mkdirSync(join(home, ".claude"), { recursive: true });
    symlinkSync(join(home, ".claude"), join(project, "notes"));

    expect(writes("notes/settings.json")).toBe(true);
  });
});

describe("other file edits", () => {
  it("are left to Claude Code's own rules", () => {
    expect(writes("src/settings.json")).toBe(false);
    expect(writes(".vscode/settings.json")).toBe(false);
    expect(writes("~/.claude/projects/app/memory/MEMORY.md")).toBe(false);
  });

  it("are left alone when the call names no file", () => {
    expect(editsClaudeSettings("Write", {}, project, where)).toBe(false);
  });

  it("are not looked at for tools that do not write a file", () => {
    expect(writes("~/.claude/settings.json", "Read")).toBe(false);
    expect(writes("~/.claude/settings.json", "Bash")).toBe(false);
  });
});
