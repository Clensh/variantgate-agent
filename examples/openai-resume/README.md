# Resume one OpenAI Agents SDK run twice

[Open the notebook in Colab](https://colab.research.google.com/github/Clensh/variantgate-agent/blob/main/examples/openai-resume/replay.ipynb).
Run all cells, then change `"deny"` to `"approve"` in the last code cell and rerun it.
Two asyncio tasks each restore the same saved pause. Both invoke the tool.
Only one row appears in the shipping ledger. Change `changed` to `True` to try
a decision on a different order. Neither task should ship anything.

The scripted model always finishes with the same message. The evidence is in
the list of tool calls and the rows in SQLite. The table lives for one trial.
Its unique order ID protects only that write. A real carrier needs its own
stable shipment ID and a way to check the result after a lost response.

## Run locally

From this directory with Python 3.12 in a fresh virtual environment, run

```sh
python -m pip install -r requirements.txt
python -m unittest -v
```

The tests use the published SDKs and simulate inbox responses. No OpenAI
key, VariantGate key or network connection is needed after installation.

## Answer in VariantGate

1. [Start a free inbox](https://variantgate.com/login?from=openai-resume&utm_source=github&utm_medium=example&utm_campaign=openai_resume).
   Under Agents, create a short-lived key scoped to `demo.ship`.
2. Supply it as `VARIANTGATE_KEY` through your local secret manager.
   Keep the key out of Colab, source files and shell history.
3. Run `python inbox.py`. Deny the request within two minutes. Expect
   `Tool calls: []`. Run again and approve the unchanged request. Expect
   `Tool calls: ['A17']` and a successful outcome in the inbox.
4. Revoke the key when done.

Each invocation sends one real request for a simulated shipment. This
single-user terminal script blocks while you decide and resumes once.
It never calls a carrier. The notebook runs the two-copy experiment
separately. For the full integration see the
[Python guide](https://variantgate.com/docs/integrations/openai-agents?utm_source=github&utm_medium=example&utm_campaign=openai_resume#python).
