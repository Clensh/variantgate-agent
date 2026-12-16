// Read only the plugin list and compare files. Never import an installed hook.
import { readFileSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const reference = fileURLToPath(
  new URL("../../integrations/claude-code/", import.meta.url)
);
const invalid =
  "Run claude plugin list --json in your project and pipe it here.";

function compare(directory, file) {
  let expected;
  try {
    expected = readFileSync(join(reference, file));
  } catch {
    return "Incomplete reference. Use a fresh clone of Clensh/variantgate-agent.";
  }
  const installed = join(directory, file);
  try {
    const stat = statSync(installed);
    if (!stat.isFile()) {
      return `Missing file: ${file}. Reinstall the plugin.`;
    }
    if (
      stat.size !== expected.length ||
      !expected.equals(readFileSync(installed))
    ) {
      return `Different file: ${file}. Check that the release and checkout match before using it.`;
    }
    return null;
  } catch {
    return `Cannot read ${file}. Check the install path or reinstall the plugin.`;
  }
}

function inspect(plugins) {
  if (
    !Array.isArray(plugins) ||
    plugins.some((item) => typeof item?.id !== "string")
  ) {
    return invalid;
  }
  const copies = plugins.filter(({ id }) => id.startsWith("variantgate@"));
  if (!copies.length) {
    return "VariantGate is missing. Install it from one marketplace.";
  }
  const active = copies.filter(
    (item) => item.enabled === true && item.projectEnabled !== false
  );
  if (!active.length) {
    return "No enabled copy. Check /plugin in this project and enable one copy.";
  }
  if (active.length > 1) {
    return "Multiple enabled copies. Keep one to avoid duplicate requests.";
  }
  const [plugin] = active;
  if (plugin.errors?.length || !isAbsolute(plugin.installPath ?? "")) {
    return "Check plugin errors and the install path in /plugin.";
  }
  for (const file of [
    ".claude-plugin/plugin.json",
    "hooks/hooks.json",
    "hooks/variantgate.mjs",
  ]) {
    const issue = compare(plugin.installPath, file);
    if (issue) {
      return issue;
    }
  }
  return null;
}

function check() {
  try {
    return inspect(JSON.parse(readFileSync(0, "utf8")));
  } catch {
    return invalid;
  }
}

const issue = check();
if (issue) {
  process.stderr.write(`${issue}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(
    "One enabled copy. Manifest, hook configuration and runner match this checkout.\nRestart Claude Code and deny a Bash pwd request to test enforcement.\n"
  );
}
