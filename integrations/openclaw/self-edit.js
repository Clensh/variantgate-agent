/**
 * OpenClaw's file tools can rewrite OpenClaw's own settings: one `write` to
 * `~/.openclaw/openclaw.json` can turn command approvals off, or turn this
 * plugin off, from the next turn on. So a `write`, `edit` or `apply_patch`
 * that touches OpenClaw's state folder is asked about even when the plugin's
 * `tools` list leaves file tools out. The agent workspaces OpenClaw keeps in
 * that folder (`workspace`, `workspace-<agent>`) are left alone.
 *
 * Paths are compared after following symlinks, ignoring case where the file
 * system does, and a relative path that climbs with `..` is always asked
 * about. This only ever adds a question; it never lets a call through.
 */

import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  normalize,
  relative,
  sep,
} from "node:path";

export const FILE_TOOLS = ["write", "edit", "apply_patch"];
const PATCH_PATH =
  /^\*\*\* (?:Add File|Update File|Delete File|Move to): (?<path>.+)$/gmu;
const SEGMENTS = /[\\/]+/u;
const STATE_NAME = /^\.openclaw(?:-.*)?$/iu;
const WORKSPACE_NAME = /^workspace(?:-.*)?$/iu;
const CONFIG_NAME = /^openclaw\.json/iu;
const FOLDS_CASE = ["darwin", "win32"].includes(process.platform);

function filled(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function homeOf(env) {
  return filled(env.OPENCLAW_HOME) ?? homedir();
}

/** The folders OpenClaw keeps its settings and state in. */
export function stateDirs(env = process.env) {
  const config = filled(env.OPENCLAW_CONFIG_PATH);
  return [
    filled(env.OPENCLAW_STATE_DIR),
    config && dirname(config),
    join(homeOf(env), ".openclaw"),
  ].filter(Boolean);
}

/** The file paths a file-tool call names. */
export function pathsOf(toolName, params) {
  if (toolName === "apply_patch") {
    const patch = filled(params.input) ?? filled(params.patch) ?? "";
    return [...patch.matchAll(PATCH_PATH)].map((match) =>
      match.groups.path.trim()
    );
  }
  const path =
    filled(params.path) ?? filled(params.file_path) ?? filled(params.filePath);
  return path ? [path] : [];
}

function folded(path) {
  return FOLDS_CASE ? path.toLowerCase() : path;
}

/** The path with symlinks followed as far as it exists, compared as the file system would. */
function real(path) {
  let head = normalize(path);
  const tail = [];
  for (;;) {
    try {
      return folded(join(realpathSync.native(head), ...tail.reverse()));
    } catch {
      const parent = dirname(head);
      if (parent === head) {
        return folded(normalize(path));
      }
      tail.push(basename(head));
      head = parent;
    }
  }
}

/** True for a path inside `dir` that is not one of the agent workspaces kept there. */
function inState(path, dir) {
  const rest = relative(real(dir), path);
  if (rest === "") {
    return true;
  }
  if (rest.startsWith("..") || isAbsolute(rest)) {
    return false;
  }
  const [first] = rest.split(sep);
  return !WORKSPACE_NAME.test(first) || CONFIG_NAME.test(basename(path));
}

/** True when a path names a `.openclaw` folder outside an agent workspace, or a config file. */
function namesOpenClaw(path) {
  const parts = path.split(SEGMENTS);
  if (CONFIG_NAME.test(parts.at(-1) ?? "")) {
    return true;
  }
  return parts.some(
    (part, at) =>
      STATE_NAME.test(part) && !WORKSPACE_NAME.test(parts[at + 1] ?? "")
  );
}

/** True when the resolved path is OpenClaw's state, by name or by place. */
function stateTarget(target, env) {
  return (
    namesOpenClaw(target) || stateDirs(env).some((dir) => inState(target, dir))
  );
}

function touches(path, env) {
  const expanded =
    path === "~" || path.startsWith("~/")
      ? join(homeOf(env), path.slice(1))
      : path;
  const lexical = normalize(expanded);
  if (namesOpenClaw(lexical)) {
    return true;
  }
  if (isAbsolute(lexical)) {
    return stateTarget(real(lexical), env);
  }
  // Relative to a workspace the hook is not told about, which may sit inside
  // ~/.openclaw: climbing out is always asked about, and the path is checked
  // through symlinks from the places a workspace usually is.
  if (lexical.split(SEGMENTS).includes("..")) {
    return true;
  }
  const bases = [
    process.cwd(),
    ...stateDirs(env).map((dir) => join(dir, "workspace")),
  ];
  return bases.some((base) => stateTarget(real(join(base, lexical)), env));
}

/** True when a file-tool call writes into OpenClaw's own settings or state. */
export function touchesOpenClaw(toolName, params, env = process.env) {
  if (!FILE_TOOLS.includes(toolName)) {
    return false;
  }
  return pathsOf(toolName, params).some((path) => touches(path, env));
}
