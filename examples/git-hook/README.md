# Approve a Git push from your phone

An agent asks to push `main`. Which commit would actually land? This Git pre-push hook reads the update Git has prepared and shows the GitHub repository, destination branch and full object IDs in one approval request. Git waits for the answer.

## Try it without an account

Use Git 2.28+ and Node.js 20+ on macOS or Linux.

```sh
git clone --depth 1 https://github.com/Clensh/variantgate-agent.git
cd variantgate-agent
node examples/git-hook/run.mjs
```

Look at the two **Local remote** lines. The denial leaves the first remote empty. The approval puts the printed commit on `refs/heads/trial` in the second.

These are real pushes to temporary bare repositories. The script replaces SSH with a local Git process and simulates the reviewer on loopback. It ignores your login, uses empty commits and removes the repositories afterwards. Nothing goes to GitHub. Run all checks with `node --test examples/git-hook/replay.test.mjs`.

## Decide one push yourself

[Open a free inbox](https://variantgate.com/login?from=git-pre-push&utm_source=github&utm_medium=readme&utm_campaign=git_push) and sign in as a guest. From the same checkout, connect the CLI once and run the trial.

```sh
node hooks/variantgate.mjs login --name "Git push"
node examples/git-hook/run.mjs --inbox
```

Deny the request for `example/approval-trial`. Expect an empty remote and exit 1. Run the second command again and approve within two minutes. Compare the ID in the inbox with the ID Git received. Each run uses one real request. The push still stays local. Workspace rules apply, so use a workspace without an automatic answer for `git.push.branch` to decide yourself.

The CLI saves an agent key on this machine. A key supplied through `VARIANTGATE_KEY` takes precedence. Run `node hooks/variantgate.mjs logout` to disconnect the saved login.

## Use it in a trusted clone

Keep this checkout outside the project the agent edits. Review [the hook](pre-push.mjs) and [the request fields](request.mjs) first. In the project, check `git config --get core.hooksPath` and `git rev-parse --git-path hooks/pre-push` to locate existing hooks. Preserve any checks already there.

For a new executable `pre-push` shell hook, use the following with your absolute path. With Husky, put the second line in `.husky/pre-push`. The hook needs Git’s original arguments and stdin. If another check also reads stdin, arrange to give both the complete input before using this.

```sh
#!/bin/sh
exec node "/absolute/path/to/variantgate-agent/examples/git-hook/pre-push.mjs" "$@"
```

Start on a disposable branch. The hook sends the repository name, destination ref, previous object ID (zeros on creation) and proposed ID. No diff, commit message or raw remote URL is sent. It accepts a single SHA-1 branch creation or update on github.com over standard SSH or HTTPS. It blocks deletions, tags, multiple updates, empty input, URL credentials and unsupported branch names. Branch names must start with an ASCII letter, digit or underscore and use only those characters plus dots, slashes and hyphens, up to 160 characters.

A denial, changed approval, pause, missing key or API failure stops the push. Git can still reject an approved push. The hook cannot distinguish a force push from a normal update or tell whether the server accepted it. Git contacts the remote before the hook runs, and even a dry run can ask for approval.

Local hooks only cover clients that run them. Someone who controls the clone can skip or change a hook. Keep branch protection and required reviews on the server. To remove the check, remove only the line or file you added.
