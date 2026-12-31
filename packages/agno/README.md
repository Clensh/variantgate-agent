# variantgate-agno

Review a paused [Agno](https://github.com/agno-agi/agno) tool call from your
phone. A scripted agent asks to archive record A7. The example runs Agno's
pause and resume loop with an in-memory database. It needs no model account
and touches no real records.

## Try a disconnected inbox

With [uv](https://docs.astral.sh/uv/) and Python 3.11 or newer, run

```sh
uvx variantgate-agno@0.1.0
```

Look for `Archived in memory: []`. After installation this works offline.
The agent gets a refusal and finishes the turn. No key is read.

## Decide from another device

[Open a free inbox](https://variantgate.com/login?from=agno-archive&utm_source=pypi&utm_medium=readme&utm_campaign=agno_archive)
as a guest. In **Agents**, create a short-lived key scoped to `demo.archive`
in a workspace without rules. Keep the inbox open.

```sh
uvx variantgate-agno@0.1.0 --inbox
```

Paste the key at the hidden prompt. Each run sends one real request to
VariantGate. Deny it within two minutes. Expect an empty archive and exit
code 1. Run again and approve **Run archive with record_id=A7** unchanged.
This time you should see `Archived in memory: ['A7']` and exit code 0.
Revoke the key afterwards.

## Use a paused run

Install with `python -m pip install variantgate-agno`. For an existing
synchronous Agno agent, register a local `archive(record_id: str)` tool
with `@tool(requires_confirmation=True)`. Set `VARIANTGATE_KEY` in the
agent environment. Use a separate action for each operation.

```python
from variantgate import ApprovalClient
from variantgate_agno import review_record


def review_archive(agent, result):
    if not result.is_paused:
        raise ValueError("Expected a paused run")
    (pending,) = result.active_requirements
    review_record(
        pending,
        client=ApprovalClient("records"),
        tool="archive",
        argument="record_id",
        action="records.archive",
    )
    return agent.continue_run(result, requirements=result.requirements)
```

Call `review_archive(agent, result)` on a fresh pause. Only an unchanged,
allowed approval for this exact action and summary confirms the call.
A denial, edit, timeout, paused workspace or API failure rejects it.
Workspace rules can decide automatically. Resuming a refusal lets the model
respond and potentially ask again. Handle any new pause separately.

Use one worker and one pending confirmation. Discard the run on an exception.
A changed call ID or record during review raises `ValueError`. Never reuse a
confirmed run or let another worker modify it. Enforce idempotency in the tool.

This helper accepts one public string ID per call. Names and IDs must start
with an ASCII letter, digit or underscore and contain at most 64 letters,
digits, underscores, dots or hyphens. The tool name, argument name and ID
appear in the inbox. Use immutable IDs that identify exactly what will change.
For payments, batches or webhook resumption, see the
[Agno guide](https://variantgate.com/docs/integrations/agno?utm_source=pypi&utm_medium=readme&utm_campaign=agno_archive).
