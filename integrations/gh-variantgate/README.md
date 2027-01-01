# Ask before testing a pull request

`gh variantgate` lets someone approve a test run for one GitHub PR commit from a phone or browser. It reads the PR without checking out the branch. It never runs tests, posts a review, changes branch protection or merges anything.

## Try it without a pull request

Install with GitHub CLI and Node.js 20+ on macOS or Linux. Review the
[launcher](gh-variantgate) and [trial](trial.mjs) first. If you already
installed the extension, use `gh extension upgrade variantgate`.

```sh
gh extension install Clensh/gh-variantgate
gh variantgate trial
```

Look for **original commit matched. New push blocked.** The offline check
previews a fictional PR, then tries to ask after the commit changes.
It uses the same [commit check](request.mjs) as a real request. It reads
no repository, sends no request and runs no tests from a PR.

### Decide from your phone

[Open a free inbox](https://variantgate.com/login?from=gh-trial&utm_source=gh_extension&utm_medium=readme&utm_campaign=gh_trial).
Under **Agents**, make a short-lived key scoped to `demo.pr.test`.
Use a workspace with no automatic rules. In Bash, paste the key at the
hidden prompt. The subshell keeps the key out of your shell history.

```bash
(
  read -rsp 'Trial key: ' VARIANTGATE_KEY || exit 2
  echo
  export VARIANTGATE_KEY
  unset VARIANTGATE_API_URL
  gh variantgate trial --inbox
)
```

Match the trial label in the inbox. Deny within two minutes. Expect
**Result withheld** and exit 1. Run the block again, approve the new
request without edits and look for **Simulated result for fictional PR
#42: passed.** Each run asks once. A connection error can also withhold
the result, so check the decision in the inbox. Revoke the trial key.

This exercise uses the key you enter and ignores the saved CLI login.
It only asks to print a line. Neither trial command authorizes testing
a real commit.

## Preview a real request

In a trusted GitHub.com checkout, switch to a branch with an open PR
and run the first command. Outside a checkout, use the second form with
your repository and PR number.

```sh
gh variantgate preview
gh variantgate preview OWNER/REPO 42
```

Preview reads GitHub only. Check the PR URL and full commit ID in the
printed command before sending it. You can preview without a VariantGate
account.

## Deny a test run

1. Run `gh variantgate login` unless you already have a VariantGate key. Match the terminal code in your browser and choose your workspace. Login replaces the saved key shared with the VariantGate CLI.
2. Run the exact `gh variantgate ask` command from preview. If someone pushed another commit, the command stops before submitting. Review the new head before asking again.
3. Deny the request in your inbox. The command exits with code 1. Run it again and approve within two minutes to see exit code 0. Each submission is a real request and existing workspace rules apply.

Only **ask** returning 0 authorizes testing that exact commit. Treat every other result as a stop, including an edited approval. A push can happen while you wait. Use the reviewed commit ID in your test runner, never the latest branch tip. Keep untrusted code isolated from credentials. A preview or a successful login gives no permission to run tests.

The request names the repository, PR number, URL and head SHA. Use a workspace where that information can be shared. The extension asks GitHub only for the URL, state and head SHA. It sends no PR title, body, diff or GitHub credential to VariantGate.

[Use approvals in GitHub Actions](https://variantgate.com/docs/integrations/github-actions?utm_source=gh_extension&utm_medium=readme&utm_campaign=pr_test) · [Get help](https://github.com/Clensh/gh-variantgate/issues)

## Update or remove

Run `gh extension upgrade variantgate` to update. To retire the key, revoke it in your workspace and run `gh variantgate logout` to forget the saved copy. Removing the extension alone keeps the key.

```sh
gh extension remove variantgate
```

The installer clones the [extension repository](https://github.com/Clensh/gh-variantgate), which includes the MIT-licensed [VariantGate CLI](https://github.com/Clensh/variantgate-agent/tree/main/packages/agent) bundled as `variantgate.mjs`. No npm install is needed. Run `node --test request.test.mjs trial.test.mjs` in the extension directory to test request construction offline.
