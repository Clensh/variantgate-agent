# VariantGate for Open WebUI

An Open WebUI tool with one function, `ask_for_approval`. The model calls it before it sends, pays, deletes or publishes something; the question reaches a person on their phone, in Slack, Telegram or email, or in the VariantGate inbox, and rules an owner wrote in advance can answer the routine cases. The tool waits for the answer and tells the model `ALLOWED` only after an explicit, unchanged yes.

Guide: https://variantgate.com/docs/integrations/open-webui

## Setup

1. Make a free VariantGate workspace at https://variantgate.com/login (no card; you can start without an email) and make an agent key under **Agents**. The key can only ask and read its own requests; it can never approve anything.
2. In Open WebUI, open **Workspace > Tools > +**, paste [`variantgate_approval.py`](variantgate_approval.py) and save. Open WebUI installs the `variantgate` package named in the file's header. Or press **Get tool** on the [openwebui.com listing](https://openwebui.com/posts/18849562-30e8-4e6b-8028-1b2527ab9417) to import the same file.
3. Press **Valves** on the tool's row, paste the key, and pick the wait (1 to 30 minutes, default 5).
4. Turn the tool on for a model and tell it when to ask, for example: "Before you send, pay, delete, publish or change anything outside this chat, call ask_for_approval with the exact values. Go ahead only if its answer starts with ALLOWED."

## What the model reads

| What happened | Answer starts with |
|---|---|
| A person approved it, or an allow rule an owner wrote | `ALLOWED` |
| A person denied it (with their note) | `NOT ALLOWED` |
| Nobody decided in time (the request is withdrawn, so nobody can approve it later) | `NOT ALLOWED` |
| Approved only in a changed version (recorded as not done) | `NOT ALLOWED` |
| Paused, no key, a wrong key, or VariantGate unreachable | `NOT ALLOWED` |

The model decides whether to call the tool, so this is a request, not a gate: a model can skip it. For actions that must never run unapproved, check in the code that acts. If the person chatting should approve each tool call themselves, Open WebUI 0.14's own tool permissions do that in the chat.

The tool connects only to `https://api.variantgate.com` and sends its parameters and the agent name. Tested on Open WebUI 0.14.0.

## Tests

```sh
uv run --no-project --with variantgate --with pydantic --with pytest python -m pytest tests
```

MIT licensed.
