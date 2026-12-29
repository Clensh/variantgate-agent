import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { plan, usage } from "./request.mjs";

function read(repo, number) {
  try {
    const output = execFileSync(
      "gh",
      [
        "pr",
        "view",
        number,
        "--repo",
        `github.com/${repo}`,
        "--json",
        "url,state,headRefOid",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15_000 }
    );
    return JSON.parse(output);
  } catch (cause) {
    throw new Error(
      "Could not read the PR. Check gh auth status and repository access.",
      { cause }
    );
  }
}

function command(args) {
  if (args.length === 1) {
    const [verb] = args;
    if (["--help", "-h", "help"].includes(verb)) {
      return { preview: usage };
    }
    if (verb === "login") {
      return { args: ["login", "--name", "GitHub CLI"] };
    }
    if (verb === "logout") {
      return { args };
    }
  }
  return plan(args, read);
}

try {
  if (Number.parseInt(process.versions.node, 10) < 20) {
    throw new Error("gh variantgate requires Node.js 20 or newer.");
  }
  const result = command(process.argv.slice(2));
  if (result.preview) {
    process.stdout.write(`${result.preview}\n`);
  } else {
    const runner = new URL("./variantgate.mjs", import.meta.url);
    process.argv = [process.execPath, fileURLToPath(runner), ...result.args];
    await import(runner.href);
  }
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 2;
}
