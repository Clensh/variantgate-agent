# Ask before testing a pull request

`gh variantgate` lets someone approve a test run for one GitHub PR commit from a phone or browser. It reads the PR without checking out the branch. It never runs tests, posts a review, changes branch protection or merges anything.

## Preview a request

Use GitHub CLI signed in to GitHub.com and Node.js 20+ on macOS or Linux. Review the [launcher](gh-variantgate) and [request builder](request.mjs) before installing.

```sh
gh extension install Clensh/gh-variantgate
gh variantgate --help
gh variantgate preview OWNER/REPO 42
```

Replace `OWNER/REPO` and `42` with an open PR you can read. Preview uses GitHub only. It prints the PR URL and a command with the full commit ID. You can try it without a VariantGate account.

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

The installer clones the [extension repository](https://github.com/Clensh/gh-variantgate), which includes the MIT-licensed [VariantGate CLI](https://github.com/Clensh/variantgate-agent/tree/main/packages/agent) bundled as `variantgate.mjs`. No npm install is needed. Run `node --test request.test.mjs` in the extension directory to test request construction offline.
