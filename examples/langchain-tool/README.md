# Try two LangChain approvals

[Run two invoices in Colab](https://colab.research.google.com/github/Clensh/variantgate-agent/blob/main/examples/langchain-tool/batch.ipynb) to try two calls in a single model turn. Approve A1, reverse the proposals and check the ledger. Then change the proposed amount while keeping the original approval. No VariantGate account or model key is needed. Colab may require a Google sign-in.

## Run one call at a time in a terminal

Does approving one invoice let the next one through? Run a real LangChain
agent with a scripted model and the published VariantGate middleware.
You need [uv](https://docs.astral.sh/uv/) to fetch the Python dependencies.
The default run uses a local prompt and an in-memory ledger. It needs no
account or model key and sends no email or payment.

```bash
git clone https://github.com/Clensh/variantgate-agent.git
cd variantgate-agent/examples/langchain-tool
uv run two_invoices.py
```

1. Type `approve` for A1 (€25). Press Enter for B2 (€2,500).
   Look for `Final ledger: A1 €25.00`. The two calls use the same tool.
2. Run again and type `lower` for A1. This simulates approving only €10.
   The middleware refuses to run the original €25 call. Press Enter for B2
   and the ledger stays empty. The tool below shows how to accept a reduction.

## Use your inbox

[Open an inbox](https://variantgate.com/login?from=langchain-invoices&utm_source=github&utm_medium=example&utm_campaign=langchain_invoices)
and create an agent key under Agents. In an interactive terminal run
`uv run two_invoices.py --inbox` and paste the key at the hidden prompt.
This sends two real `demo.invoice` requests to the hosted service, one at
a time. Keep the inbox open for the second decision. Workspace rules may
answer automatically. Only the ledger is local and it resets on every run.

The terminal client simulates decisions for this exercise. Never use it to
authorize real work. To run the tests, use
`uv run --with langchain-variantgate==0.1.2 python -m unittest`.

## Check inside the tool instead

This separate example simulates emailing an invoice only after a person approves it in
[VariantGate](https://variantgate.com). The check lives inside the tool,
before the call that acts, so no prompt can talk the model past it.

```bash
pip install -r requirements.txt
export VARIANTGATE_KEY=...     # an agent key: https://variantgate.com/connect
python main.py ana@example.com 120.00
```

Approve or deny the request in your inbox. The tool:

- sends only when `allowed` is true (an approval does not count while the
  workspace is paused);
- bills the `approved_amount`, since a person may approve less than asked;
- does nothing if a person reworded the request, and records why;
- answers the model with a sentence on a no, so it tells the user instead of
  trying another way.

More in the [LangChain guide](https://variantgate.com/docs/integrations/langchain).
