# LangChain tool with human approval

A LangChain tool that emails an invoice only after a person approves it in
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
