import { mkdir, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { clients, describe, replay, scenarios } from "./cases.mjs";

const runner = fileURLToPath(
  new URL("../../hooks/variantgate.mjs", import.meta.url)
);
const directory = new URL("./responses/", import.meta.url);
const guides = new Map([
  ["amp", ["Amp", "amp"]],
  ["claude-code", ["Claude Code", "claude-code"]],
  ["cline", ["Cline", "cline"]],
  ["codex", ["Codex", "codex"]],
  ["copilot", ["Copilot CLI", "copilot-cli"]],
  ["crush", ["Crush", "crush"]],
  ["cursor", ["Cursor", "cursor"]],
  ["droid", ["Factory Droid", "factory-droid"]],
  ["gemini", ["Gemini CLI", "gemini-cli"]],
  ["goose", ["goose", "goose"]],
  ["kilo", ["Kilo Code", "kilo-code"]],
  ["opencode", ["OpenCode", "opencode"]],
  ["pi", ["Pi", "pi"]],
  ["qwen-code", ["Qwen Code", "qwen-code"]],
]);

// Pull the decision field out of the escaped stream for narrow screens.
function signal({ stdout, code }) {
  if (!stdout) {
    return code === 2
      ? "No stdout. Read the error on stderr."
      : "Both streams are empty.";
  }
  const body = JSON.parse(stdout);
  const fields = body.hookSpecificOutput ?? body;
  const prefix = body.hookSpecificOutput ? "hookSpecificOutput." : "";
  for (const key of [
    "cancel",
    "permissionDecision",
    "decision",
    "permission",
    "additionalContext",
  ]) {
    if (Object.hasOwn(fields, key)) {
      return `\`${prefix}${key}\` is \`${JSON.stringify(fields[key])}\`.`;
    }
  }
  throw new Error("Missing decision field");
}

function exchange(scenario, result) {
  const label = describe(result);
  if (label === "unknown") {
    throw new Error(`Unrecognized hook response for ${scenario}`);
  }
  const output = JSON.stringify(
    {
      exit: result.code,
      stderr: result.stderr.replaceAll(runner, "hooks/variantgate.mjs"),
      stdout: result.stdout.replaceAll(runner, "hooks/variantgate.mjs"),
    },
    null,
    2
  );
  return [
    `## ${scenario} · ${label}`,
    "",
    `Exit ${result.code}. ${signal(result)}`,
    "",
    "```json",
    output,
    "```",
    "",
  ].join("\n");
}

const intro =
  "A synthetic shell call proposes `git push origin main`. A local reviewer simulates each decision. No push runs. These are VariantGate hook responses. Check separately that your agent loads the hook and respects a denial.";
const meaning =
  "Exit 2 signals an error. On approval, `context` adds a note and `silent` returns no text. Both leave the agent’s own checks in place. Exit 0 alone never means permission.";

async function capture(kind) {
  const [name, slug] = guides.get(kind);
  const results = await Promise.all(
    scenarios.map((scenario) => replay(kind, scenario))
  );
  const [missing, denied, expired, paused, edited, approved] =
    results.map(describe);
  const guide = `https://variantgate.com/docs/integrations/${slug}?utm_source=github&utm_medium=reference&utm_campaign=hook_responses`;
  const page = [
    `# ${name} approval hook responses`,
    intro,
    `[Compare all hooks](README.md) · [Install for ${name}](${guide})`,
    `Denying the push returns **${denied}**. Approving only a push to staging returns **${edited}** for the original command. Approving it unchanged returns **${approved}**.`,
    meaning,
    "## Reproduce the edited decision",
    `\`node examples/compare-hook/run.mjs ${kind} edited\``,
    "Run from the [public clone](../README.md). To [decide a harmless greeting yourself](../README.md#try-one-decision-from-your-phone), replace `edited` with `--inbox` after login.",
    "## Input",
    ["```json", JSON.stringify(clients.get(kind), null, 2), "```"].join("\n"),
    "The records below show both streams as JSON strings. The login instructions use a relative runner path. In the paused case the reviewer approved the push but the workspace is paused.",
    ...scenarios.map((scenario, i) => exchange(scenario, results[i]).trimEnd()),
  ].join("\n\n");

  if (denied !== expired || denied !== paused || denied !== edited) {
    throw new Error(
      `Refusal responses differ for ${kind}. Split the summary column.`
    );
  }
  if (page.includes(runner) || page.includes("offline-demo")) {
    throw new Error("The response includes local configuration");
  }
  await writeFile(new URL(`${kind}.md`, directory), `${page}\n`);
  return `| [${name}](${kind}.md) | ${missing} | ${denied} | ${approved} |`;
}

await mkdir(directory, { recursive: true });
const index = [
  "# What does an approval hook return?",
  "",
  intro,
  "",
  "Select an agent to see the input, exit code, stdout and stderr. The refusal column covers four separate runs — denial, expiry, a paused workspace and an edit that permits only staging.",
  "",
  "| Agent | No key | Refusal | Approved unchanged |",
  "| --- | --- | --- | --- |",
];
for await (const row of Readable.from(guides.keys()).map(capture)) {
  index.push(row);
}
index.push(
  "",
  meaning,
  "",
  "[Run the comparison or try your own decision](../README.md). Regenerate these pages with `node examples/compare-hook/report.mjs` from the public clone.",
  ""
);
await writeFile(new URL("README.md", directory), index.join("\n"));
