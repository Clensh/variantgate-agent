# Can one approval run a Pydantic AI tool twice?

Yes. Two workers can pick up the same paused conversation. This example
resumes it twice in sequence and counts what the tool actually recorded.
The shop, order A1 and €25 refund exist only in memory.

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
