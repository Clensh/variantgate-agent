# VariantGate approval

A GitHub Action that pauses a job until a person approves it. The question goes to the [VariantGate](https://variantgate.com/?utm_source=github&utm_medium=action-readme) inbox, a phone notification, Slack, Teams, Discord, Telegram or email, and the job goes on only after an explicit yes. A denial, no answer in time, or any error fails the step.

It works in private repositories on every GitHub plan. GitHub's own required reviewers for environments are, in GitHub's words, "only available for public repositories" on the Free, Pro and Team plans ([docs](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)).

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v7
      - uses: Clensh/variantgate-approval@v1
        with:
          key: ${{ secrets.VARIANTGATE_KEY }}
          action: deploy.production
          summary: Deploy ${{ github.sha }} to production
      - run: ./deploy.sh
```

## Try a phone approval without GitHub minutes

Use Node 24 and a trusted copy of this repo. Preview the request offline.

```sh
git clone --depth 1 --branch v1.0.2 https://github.com/Clensh/variantgate-approval.git
cd variantgate-approval
node local.mjs
```

[Open your inbox](https://variantgate.com/login?from=actions-inbox&utm_source=github&utm_medium=readme&utm_campaign=actions_inbox).
Under Agents create a dedicated test key with no matching rules. Run this
block in Bash. Paste the key only at the hidden prompt. The subshell keeps
the new variable out of your parent shell.

```bash
(
  read -rsp 'Test key: ' VARIANTGATE_KEY || exit 2
  echo
  export VARIANTGATE_KEY
  node local.mjs --inbox
)
```

Match the trial label on your phone. Deny within two minutes and check for
“Greeting skipped” and exit 1. Run the block again. Approve the new request
unchanged to print “Hello from VariantGate!” and exit 0. Check the inbox
if the greeting is skipped, since a connection error also stops the step.
Revoke the key afterwards.

Each submission uses one request. [The local script](local.mjs) calls the
action with a fixed greeting and no repository context. Use the
[manual workflow](https://github.com/Clensh/variantgate-agent/tree/main/examples/github-actions)
to check GitHub permissions and secrets separately.

## Try a refusal locally

With Node 24, run `node --test trial.test.mjs` from this checkout. The
[test](trial.test.mjs) starts the actual action in a fresh process for each
case. It passes a dummy key and a loopback API address. No account, GitHub
runner or deployment is involved.

All six tests should pass. Read the exit code in each test name. Only the
unchanged approval exits 0 and writes `allowed=true` to the step output.
Denial, expiry, a pause and an edit all exit 1. The sixth response deliberately
contradicts itself by saying both denied and allowed. That fails too.

For a [first inbox decision](https://variantgate.com/docs/integrations/github-actions?utm_source=github&utm_medium=example&utm_campaign=actions_local#step-1),
replace the deploy command above with `echo approved` on a trusted branch.
Deny the first request and check that GitHub skips the echo step. Approve a
second run and check that it prints the message. Keep the default failure
handling on the approval step.

## Set up

1. Make a free VariantGate workspace at [variantgate.com](https://variantgate.com/login?from=github-action-readme) (free for 100 requests a month, one person).
2. Under Agents, create a key named after the pipeline. The key can ask and read its own requests; it can never approve anything.
3. In GitHub, open Settings, Secrets and variables, Actions, and add the key as `VARIANTGATE_KEY`.
4. Turn on a phone notification, Slack, Teams, Discord, Telegram or email under Settings in VariantGate, so you hear about the request away from the inbox.

## What the person sees

The step's `summary`, its `action`, your `details`, and these from the run: the repository, ref, commit, workflow, job, event, who started it, and a link to the run. Nothing else from the job is sent.

## Inputs

| Input | Required | Meaning |
|---|---|---|
| `key` | yes | The agent key, from a secret. |
| `action` | yes | A short name for what the job is about to do, such as `deploy.production`. Rules match on it. |
| `summary` | yes | One line for the person deciding. |
| `details` | no | A JSON object shown to the person, such as `{"env": "prod"}`. |
| `agent` | no | The name shown in the inbox. Default `github-actions`. |
| `ttl-seconds` | no | How long the request stays open, 10 seconds to 7 days. Default 15 minutes. Keep the job's `timeout-minutes` longer. |
| `amount`, `currency` | no | Money the job would move, such as `129.00` and `EUR`. Rules with a limit go by it. |
| `api-url` | no | Change it only if you run VariantGate yourself. |

## Outputs

| Output | Meaning |
|---|---|
| `request-id` | The request's id in VariantGate. |
| `status` | `approved`, `denied`, `expired` or `withdrawn`. |
| `allowed` | `true` only after an explicit, unchanged approval. |
| `approved-summary` | The wording the person approved. |

## How it decides

- The step passes only when VariantGate says `allowed: true` for an unchanged approval: a person's yes, or an `allow` rule a workspace owner wrote in advance.
- A denial, an expired request, a paused workspace, an approval of a changed version (the step cannot change what it does), a missing or wrong key and an API that stays unreachable all fail the step.
- An approval with a cancel window waits until the window ends, so a person can still stop it.
- If the job is cancelled while it waits, the request is taken back, so nobody approves something that will not run.
- On pull requests from forks GitHub passes no secrets, so the step has no key and fails with a message saying so.
- The log and the job summary never name who decided: in a public repository anyone can read them.

The action uses Node 24 and has no dependencies. Source: [Clensh/variantgate-agent](https://github.com/Clensh/variantgate-agent/tree/main/integrations/github-action). Guide: [variantgate.com/docs/integrations/github-actions](https://variantgate.com/docs/integrations/github-actions?utm_source=github&utm_medium=action-readme). License: MIT.
