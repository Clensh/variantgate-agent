# Moving a HumanLayer approval decorator to VariantGate

Have a Python agent using `@hl.require_approval()`? Find the places to review, then see what a refusal does to a real decorated function before touching your agent. The example saves a draft in a list. It has no mail transport.

## Find the calls locally

From a clean checkout of this repository, run the sample with Python 3.9 or newer.

```sh
cd examples/humanlayer
python3 -I inventory.py
```

```text
Sample | name matches only
Line 4: def send_email | choose an action and a reviewer summary
Line 8: human_as_tool | keep a separate question channel
2 candidates. Check aliases and indirect calls by hand.
```

Pass one UTF-8 file to inspect your own code, for example `python3 -I inventory.py ../../agent.py`. The script parses syntax locally. It never imports, edits or uploads the file. It prints line numbers and decorated function names, omitting argument values. Run it on trusted files only.

The names are clues. Other libraries also use `require_approval`, and aliases or dynamically built calls can escape the list. Review options such as routing by hand. Keep open questions like “which warehouse?” separate from a yes or no decision.

## Check the replacement offline

With [uv](https://docs.astral.sh/uv/), run the tests from the same directory. The first run downloads the Python SDK. Add `--offline` after `uv run` once cached.

```sh
uv run --no-project --with variantgate==0.10.0 python -m unittest -v test_migration
```

The tests use the real decorator and scripted API answers. Check the outbox after denial, expiry, a pause, a changed approval and a connection failure. Only explicit approval of the original draft puts it in the list. No key or model is needed.

## Decide from your phone

[Open a guest inbox](https://variantgate.com/login?from=decorator-trial&start=guest&utm_source=github&utm_medium=readme&utm_campaign=decorator_trial). Under **Agents**, create a key scoped to `demo.email.draft`. Use a workspace without matching automatic rules if you want to decide yourself.

```sh
uv run draft.py --inbox
```

Paste the key at the hidden prompt. The command ignores environment credentials and targets the hosted API. Each run submits one fixed sample preview and summary. No source file goes to the API.

1. Deny within two minutes. Expect `Drafts in memory: 0` and exit 1.
2. Run again and approve with an edited summary. The original stays blocked, exit 3.
3. Run again and approve unchanged. Expect `Drafts in memory: 1` and exit 0. The draft disappears on exit.

A connection or input error exits 2. Check the inbox before retrying. An outcome report can fail after a function ran.

## Move one function

Read [prepare in draft.py](draft.py). Replace the old decorator on a **test double** first. Give it a stable action, derive the summary and preview from the same immutable arguments the function receives, and keep the side effect inside the decorated body. Include every argument in the callbacks, even ones you leave out of the summary. Avoid sensitive data in summaries, previews, returned strings and exception messages.

Run the refusal tests against that double before wiring up a real sender. Handle `ChangedApprovalError` before `NotApprovedError`. A changed summary cannot rewrite Python arguments. If you need a reviewer to supply new values, design that step separately.

[Compare approval options](https://variantgate.com/compare/humanlayer-alternatives?utm_source=github&utm_medium=readme&utm_campaign=decorator_trial#moving) or read the [Python SDK guide](../../packages/python).
