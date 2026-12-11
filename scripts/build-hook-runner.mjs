/**
 * Bundles the `variantgate` command (packages/agent/src/bin.ts) into one
 * file with no dependencies, so a plugin runs its hook from the files it was
 * installed with instead of downloading a package each time it starts.
 * Plugin catalogs review one pinned commit, and a download from a URL could
 * change after that review; this file cannot. It is plain, unminified
 * JavaScript built from the source in the same commit, so anyone can rebuild
 * it and compare.
 *
 * Usage: node scripts/build-hook-runner.mjs <repository root> <output>...
 * scripts/sync-public-repo.sh runs it on the public repository's copy.
 */

import { copyFile, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build, VERSION as ROLLDOWN } from "rolldown";

/** The comment under the shebang that says where the file comes from. */
export function provenance(version) {
  return [
    `// @variantgate/agent ${version}, bundled from packages/agent/src/bin.ts`,
    `// by scripts/build-hook-runner.mjs (rolldown ${ROLLDOWN}). Do not edit:`,
    "// change the source and rebuild. MIT licensed (LICENSE in the repository).",
  ].join("\n");
}

/** Builds the runner from `root`'s source into every path in `outputs`. */
export async function buildHookRunner(root, outputs) {
  const [first, ...rest] = outputs;
  if (!first) {
    throw new Error("Name at least one output file.");
  }
  const { version } = JSON.parse(
    await readFile(join(root, "packages/agent/package.json"), "utf8")
  );
  await build({
    // Module comments are paths from here, so the file is the same
    // whichever folder the build runs in. Modules resolve to real paths,
    // so a root reached through a symlink (macOS's /var) is resolved too.
    cwd: await realpath(root),
    input: join(root, "packages/agent/src/bin.ts"),
    logLevel: "warn",
    output: { codeSplitting: false, file: first, format: "esm" },
    platform: "node",
  });
  const bundled = await readFile(first, "utf8");
  const newline = bundled.indexOf("\n");
  await writeFile(
    first,
    `${bundled.slice(0, newline + 1)}${provenance(version)}\n${bundled.slice(newline + 1)}`
  );
  await Promise.all(rest.map((output) => copyFile(first, output)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [root, ...outputs] = process.argv.slice(2);
  await buildHookRunner(root ?? ".", outputs);
}
