import { Readable } from "node:stream";
import { clients, describe, replay, scenarios } from "./cases.mjs";

const args = process.argv.slice(2);
if (args.length === 0) {
  process.stdout.write(
    "Simulated review of git push origin main. No command runs.\n"
  );
  const row = (cells) =>
    process.stdout.write(
      `${cells
        .map((cell) => cell.padEnd(14))
        .join("")
        .trimEnd()}\n`
    );
  row(["client", ...scenarios]);
  const rows = Readable.from(clients.keys()).map(async (kind) => {
    const results = await Promise.all(
      scenarios.map((name) => replay(kind, name))
    );
    return [kind, ...results.map(describe)];
  });
  for await (const cells of rows) {
    row(cells);
  }
  process.stdout.write(
    "Context and silence leave the client's own checks in place.\n"
  );
} else if (
  args.length === 2 &&
  clients.has(args[0]) &&
  scenarios.includes(args[1])
) {
  const [kind, scenario] = args;
  const { code, stdout, stderr } = await replay(kind, scenario);
  process.stdout.write(
    `${JSON.stringify({ code, input: clients.get(kind), scenario, stderr, stdout }, null, 2)}\n`
  );
} else {
  process.stderr.write(
    `Usage: node examples/compare-hook/run.mjs [${[...clients.keys()].join("|")} ${scenarios.join("|")}]\n`
  );
  process.exitCode = 1;
}
