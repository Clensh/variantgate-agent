import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { ChangedHead, plan } from "./request.mjs";

const START =
  "https://variantgate.com/login?from=gh-trial&utm_source=gh_extension&utm_medium=cli&utm_campaign=gh_trial";
const HEAD = "a".repeat(40);
const REPO = "example/service";
const NUMBER = "42";
const SAMPLE = {
  headRefOid: HEAD,
  state: "OPEN",
  url: `https://github.com/${REPO}/pull/${NUMBER}`,
};

function note(line) {
  process.stderr.write(`${line}\n`);
}

function offline() {
  const preview = plan(["preview", REPO, NUMBER], () => SAMPLE);
  const pinned = preview.preview.split("\n").at(-1).split(" ").slice(2);
  plan(pinned, () => SAMPLE);
  try {
    plan(pinned, () => ({ ...SAMPLE, headRefOid: "b".repeat(40) }));
  } catch (error) {
    if (error instanceof ChangedHead) {
      note("Fictional PR #42: original commit matched. New push blocked.");
      note(`Try a decision with a key scoped to demo.pr.test: ${START}`);
      note("Run gh variantgate trial --inbox with VARIANTGATE_KEY set.");
      return 0;
    }
    throw error;
  }
  throw new Error("The new commit passed the original check. Stop here.");
}

function ask(label) {
  const runner = fileURLToPath(new URL("./variantgate.mjs", import.meta.url));
  const args = [
    runner,
    "ask",
    "--agent",
    "gh-trial",
    "--action",
    "demo.pr.test",
    "--summary",
    `Print a simulated test result for fictional PR #42 (trial ${label})`,
    "--details",
    JSON.stringify({ fictional: true, head: HEAD }),
    "--timeout",
    "120",
    "--json",
  ];
  return spawnSync(process.execPath, args, {
    encoding: "utf8",
    env: {
      VARIANTGATE_API_URL: process.env.VARIANTGATE_API_URL,
      VARIANTGATE_KEY: process.env.VARIANTGATE_KEY.trim(),
    },
    timeout: 150_000,
  });
}

export function unchanged(result) {
  if (result.status !== 0) {
    return false;
  }
  try {
    const decision = JSON.parse(result.stdout);
    return (
      decision.allowed === true &&
      decision.status === "approved" &&
      decision.paused === false &&
      decision.changed === false
    );
  } catch {
    return false;
  }
}

export function trial(args) {
  if (!args.length) {
    return offline();
  }
  if (
    args.length !== 1 ||
    args[0] !== "--inbox" ||
    !process.env.VARIANTGATE_KEY?.trim()
  ) {
    throw new Error(
      "Use gh variantgate trial --inbox with VARIANTGATE_KEY set."
    );
  }
  const label = randomUUID().slice(0, 8);
  note(`Find trial ${label} at https://variantgate.com/inbox`);
  if (!unchanged(ask(label))) {
    note("Result withheld. Check the inbox, key and connection.");
    return 1;
  }
  process.stdout.write("Simulated result for fictional PR #42: passed.\n");
  return 0;
}
