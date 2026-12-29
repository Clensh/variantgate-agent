# Can one approval run a Pydantic AI tool twice?

Yes. Two workers can pick up the same paused conversation. This example
resumes it twice in sequence and counts what the tool actually recorded.
The orders and refunds are simulated.

## Resume after Python exits

Download [restart.py](restart.py) into a private, empty directory. With uv,
run these commands separately. The first run downloads pinned dependencies.
No model key or account is required.

```sh
uv run restart.py start shop.db
uv run restart.py resume shop.db
uv run restart.py resume shop.db
```

The first process saves the conversation and exits. Type `approve` in the
second process. The third reports `Already reviewed` and the ledger still
contains just `[('A1', 25)]`. Try another filename and press Enter to refuse.
The decision and the simulated payment commit in the same SQLite transaction.
Keep the database private. Only open files you created. Copying a pending
file creates an independent shop with its own ledger.

To answer from another device, [open a free inbox](https://variantgate.com/login?from=pydantic-restart&utm_source=github&utm_medium=example&utm_campaign=pydantic_restart)
as a guest. Under Agents, create a short-lived key scoped to `demo.refund`
in a workspace without rules. Use the same key at both hidden prompts.

```sh
uv run restart.py start inbox.db --inbox
uv run restart.py resume inbox.db
```

Start sends one real request for a simulated €25 refund. Decide within ten
minutes. Resume checks the saved request ID. If pending or paused, resume again
later. A denial, expiry, withdrawal or edited approval leaves the ledger empty.
The key is never saved in SQLite. Revoke it after the trial. If saving fails
after submission, check the inbox and deny any outstanding request before
starting again.

[How to restore the conversation](https://variantgate.com/articles/pydantic-ai-human-in-the-loop-examples?utm_source=github&utm_medium=example&utm_campaign=pydantic_restart#restart)

## Run two workers in a notebook

[Open in Colab](https://colab.research.google.com/github/Clensh/variantgate-agent/blob/main/examples/pydantic-refund/workers.ipynb) with a Google account or download
[workers.ipynb](workers.ipynb) for Jupyter. Run all cells to deny, then set
`decision` to `"approve"` and rerun the last code cell. Each worker resumes
a copy of one Pydantic AI conversation and writes through its own SQLite
connection. Compare €50 in the first shop with €25 in the second.

Try changing the amount in a retry with the same refund ID. The protected
shop rejects conflicting details. A new partial refund needs a separate ID.
The insert is the only effect here. A real payment provider must also enforce
idempotency if it processes the charge outside that transaction.

## Reproduce it locally

Review [refund.py](refund.py), then run this from the repository root with
[uv](https://docs.astral.sh/uv/). The first run downloads pinned packages.
The script uses a scripted Pydantic AI model and needs no account or API key.

```sh
uv run examples/pydantic-refund/refund.py
```

Type `approve` at each of the two prompts. Each prompt starts a separate
experiment with a fresh ledger. Expect these results on Pydantic AI 2.79.0.

```text
No duplicate check
Tool calls: 2. Entries: [('A1', 25), ('A1', 25)]
One entry per order
Tool calls: 2. Entries: [('A1', 25)]
```

Run it again and press Enter at both prompts. Both ledgers stay empty.
The decision applies to the validated arguments shown at the prompt.

The second ledger assumes one refund per order. Its list is local to one
process. Concurrent workers need a durable, atomic check, for example a
unique refund ID that the service doing the work accepts as an idempotency
key. Give legitimate partial refunds separate IDs and reuse each ID on retry.

## Approve one of two calls

One model response asks for €25 on A1 and €25 on B2. Review them in reverse
order from the repository root with the same pinned packages.

```sh
uv run examples/pydantic-refund/refund.py --pair
```

Type `approve` for B2, then press Enter for A1. Expect `Entries: [('B2', 25)]`.
Swap your answers to record only A1. Press Enter twice to record nothing.

Both calls have the same tool name and amount. The local example looks up
each call's validated arguments by `tool_call_id` and puts the answer under
that same ID. It resumes once with both answers. The IDs belong to this
pause. Keep separate conversations separate even if their call IDs match.

### Review both in the inbox

[Start a free guest workspace](https://variantgate.com/login?from=pydantic-pair&utm_source=github&utm_medium=example&utm_campaign=pydantic_pair)
without automatic rules. Under **Agents**, create a short-lived key scoped to
`demo.refund`. Leave the inbox open and paste the key at the hidden prompt.

```sh
uv run examples/pydantic-refund/refund.py --pair --inbox
```

This sends two real requests using the Pydantic AI capability. Deny A1 and
approve B2 unchanged within two minutes. Look for B2 alone in the entries.
Each tool can run as soon as its own approval arrives. Closing the terminal
or denying A1 cannot undo B2. No payment service is involved. Revoke the key
afterwards.

[See the deferred tool patterns](https://variantgate.com/articles/pydantic-ai-human-in-the-loop-examples?utm_source=github&utm_medium=example&utm_campaign=pydantic_pair#pair).

## What if the order changes after review?

Run two independent experiments with the same scripted model.

```sh
uv run examples/pydantic-refund/refund.py --scope
```

Type `approve` for A1 at €25 each time. The script edits the saved conversation
after each prompt. First it changes the amount to €2,500. Then, in a fresh run,
it changes the order to B2. Both runs should print `Entries: [('A1', 25)]`.
Press Enter to decline and that run prints `Entries: []`.

The call ID stays the same through each edit. The demo keeps the two reviewed
fields separately and passes them back in `ToolApproved(override_args=shown)`.
With a plain `ToolApproved()` we observed A1 at €2,500 and B2 at €25 instead.
The demo checks the tool name and call ID too. It only handles a single
refund with two scalar arguments. In a real app, protect the review record
and check that the original order is still refundable before acting.
If you want to refund B2, ask for a new decision.

## Try one real inbox decision

[Open an inbox](https://variantgate.com/login?from=pydantic-refund&utm_source=github&utm_medium=example&utm_campaign=pydantic_refund)
as a guest and create a key under **Agents** in a workspace without rules.
Leave the inbox open. Run the command below and paste the key at the hidden
prompt. This sends one real `demo.refund` request to VariantGate, including
the sample order and amount. No payment service is involved.

```sh
uv run examples/pydantic-refund/refund.py --inbox
```

Deny within two minutes. Expect `Entries: []`. Run again and approve unchanged
to see `Entries: [('A1', 25)]`. The capability checks the decision inside
one run. This mode does no replay. Keep the duplicate check in your own tool
because a new run can still ask again.

[Five deferred tool patterns](https://variantgate.com/articles/pydantic-ai-human-in-the-loop-examples?utm_source=github&utm_medium=example&utm_campaign=pydantic_refund)
· [Use the capability in your agent](https://variantgate.com/docs/integrations/pydantic-ai?utm_source=github&utm_medium=example&utm_campaign=pydantic_refund)
