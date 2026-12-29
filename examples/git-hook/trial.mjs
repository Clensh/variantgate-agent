import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const hook = fileURLToPath(new URL("./pre-push.mjs", import.meta.url));

// Git sees a GitHub URL. Its SSH transport runs git-receive-pack locally.
// Only the hook can reach the network, using the supplied reviewer.
export async function trial(reviewer) {
  const cwd = await mkdtemp(join(tmpdir(), "vg push "));
  const env = {
    DESTINATION: join(cwd, "destination.git"),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_SSH: join(cwd, "local-transport"),
    GIT_SSH_VARIANT: "ssh",
    HOME: cwd,
    PATH: process.env.PATH,
    VG_HOOK: hook,
    VG_NODE: process.execPath,
  };
  const git = (...args) => run("git", args, { cwd, env, timeout: 10_000 });
  try {
    await git("init", "--bare", env.DESTINATION);
    await git("init", "-b", "trial");
    await git(
      "-c",
      "user.name=Trial",
      "-c",
      "user.email=trial@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "Test push"
    );
    await mkdir(join(cwd, "review"));
    await writeFile(
      env.GIT_SSH,
      '#!/bin/sh\nexec git-receive-pack "$DESTINATION"\n',
      { mode: 0o700 }
    );
    await writeFile(
      join(cwd, "review", "pre-push"),
      '#!/bin/sh\nexec "$VG_NODE" "$VG_HOOK" "$@"\n',
      { mode: 0o700 }
    );
    const { stdout } = await git("rev-parse", "HEAD");
    const head = stdout.trim();
    const pushed = await push(cwd, {
      ...env,
      VARIANTGATE_API_URL: reviewer.VARIANTGATE_API_URL,
      VARIANTGATE_CONFIG_DIR: reviewer.VARIANTGATE_CONFIG_DIR,
      VARIANTGATE_KEY: reviewer.VARIANTGATE_KEY,
    });
    const refs = await git(
      "--git-dir",
      env.DESTINATION,
      "for-each-ref",
      "--format=%(objectname) %(refname)"
    );
    return { head, pushed, received: refs.stdout.trim() };
  } finally {
    await rm(cwd, { force: true, recursive: true });
  }
}

async function push(cwd, env) {
  try {
    await run(
      "git",
      [
        "-c",
        "core.hooksPath=review",
        "push",
        "git@github.com:example/approval-trial.git",
        "HEAD:refs/heads/trial",
      ],
      { cwd, env, timeout: 150_000 }
    );
    return true;
  } catch (error) {
    if (error.code !== 1) {
      throw new Error("Git could not complete the local trial.", {
        cause: error,
      });
    }
    return false;
  }
}
