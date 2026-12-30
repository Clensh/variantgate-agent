# Human approval for OpenAI Agents SDK function tools

Two orders arrive in one agent turn. You want a shipping label for B29,
but A17 is still on hold. Try it with a scripted agent and check the list
the Python tool actually wrote. No OpenAI key, model calls or carrier needed.

## Run locally

With [uv](https://docs.astral.sh/uv/) and Python 3.11 or newer, run

```sh
uvx variantgate-openai-agents@0.1.0
```

Type `B29` and press Enter. Look for `Labels created: ['B29']`.
Run it again and press Enter without typing anything. Expect `Labels created: []`.
This mode uses your terminal choice and runs offline after installation.
The labels live only in memory.

## Answer from your phone

1. [Open a free inbox](https://variantgate.com/login?from=openai-labels&utm_source=pypi&utm_medium=readme&utm_campaign=openai_labels).
   Use a workspace without automatic rules. Under **Agents**, create a
   short-lived key scoped to `demo.label`. Keep the inbox open.
2. Run the command below and paste the key at the hidden prompt. Keep it
   out of chat and shell history.
3. Find the two requests from `openai-labels`. Deny A17 and approve B29
   within two minutes. Check the order IDs, since the requests can arrive
   in either order. Expect `Labels created: ['B29']`. Revoke the key afterward.

```sh
uvx variantgate-openai-agents@0.1.0 --inbox
```

This submits two requests to VariantGate over HTTPS. The demo sends the
agent name, action and simulated order summaries. SDK tracing is off.
If you close the terminal, open requests can remain until expiry.

## Wrap a function tool

Install `python -m pip install variantgate-openai-agents==0.1.0`.
Supply `VARIANTGATE_KEY` through your secret manager. Register only the
returned copy with the agent.

```python
import json

from agents import Agent, function_tool
from variantgate import ApprovalClient
from variantgate_openai_agents import require_approval

labels = []


@function_tool
async def label(order: str) -> str:
    """Create one simulated shipping label."""
    labels.append(order)
    return "Recorded"


def describe(raw: str) -> str:
    fields = json.loads(raw)
    if fields not in ({"order": "A17"}, {"order": "B29"}):
        raise ValueError("Unexpected order")
    return f"Create a simulated shipping label for {fields['order']} in memory"


reviewed = require_approval(
    label, client=ApprovalClient("warehouse"), action="demo.label", describe=describe
)
agent = Agent(name="warehouse", tools=[reviewed])
```

The wrapper receives raw JSON before SDK validation. Validate it in
`describe`, include every material detail in the summary, and keep secrets
out. Use this for fixed, non-monetary actions. The wrapper sends no amount,
raw arguments or tool output. It does not report a business outcome.

Each invocation waits for its own decision without blocking the event loop.
A denial, expiry, pause or edited approval returns a refusal to the model.
An API error raises before the tool runs. A workspace owner's matching allow
rule can approve automatically. Other tools and direct calls to the original
function are outside this check. Set any tool timeout long enough for the
two-minute review and the work itself. Cancelling a wait can leave a request
in the inbox. New invocations ask again.

Existing SDK `needs_approval` checks still apply first. If you need to save
a paused run and resume it later, see the
[interruption guide](https://variantgate.com/docs/integrations/openai-agents?utm_source=pypi&utm_medium=readme&utm_campaign=openai_labels#python).
