# VariantGate for Dify

Ask a person before your Dify workflow or agent sends an email, pays, deletes or publishes something. The request reaches them on their phone, in Slack, Telegram or email, or in the VariantGate inbox; rules they wrote in advance can answer the routine cases. The tool waits for the answer and returns `allowed`, which is `true` only after an explicit, unchanged approval.

Source: https://github.com/Clensh/variantgate-agent/tree/main/integrations/dify
Guide: https://variantgate.com/docs/integrations/dify

## Setup

1. Make a free VariantGate workspace at https://variantgate.com/login (no card; you can start without an email). The Free plan has 100 requests a month and two agent keys.
2. Under **Agents**, make an agent key. It can only ask and read its own requests; it can never approve anything.
3. In Dify, install the plugin, open **Tools > VariantGate > Authorize**, and paste the key. The optional agent name is what people see on each request.

The plugin connects only to `https://api.variantgate.com`.

## Tools

### Ask for approval

| Parameter | Required | What it is |
|---|---|---|
| `action` | yes | A short, stable name such as `email.send` or `record.delete`. Rules match on it. |
| `summary` | yes | One sentence the person reads before deciding. |
| `details` | no | Longer text they can open, such as the email body. |
| `amount`, `currency` | no | Money the action moves, so a rule's amount limit applies. |
| `wait_minutes` | no | How long to wait, 1 to 9 minutes (default 5). Dify stops plugin calls after 10 minutes by default. |

Output variables: `allowed` (boolean), `status`, `request_id`, `decided_by`, `reason`.

| What happened | `allowed` | `status` |
|---|---|---|
| A person approved it, or an allow rule an owner wrote | `true` | `approved` |
| A person denied it | `false` | `denied` |
| Nobody decided within `wait_minutes` (the request is withdrawn, so nobody can approve it later) | `false` | `withdrawn` |
| Approved only in a changed version (new wording or a lower amount) | `false` | `changed` |
| The workspace or this agent is paused | `false` | `paused` |
| Missing action or summary | `false` | `invalid` |
| Wrong key, or VariantGate could not be reached | `false` | `error` |

### Report outcome

After an approved action ran, pass its `request_id` and `succeeded` or `failed` (and an optional note), so the record shows what happened.

## In a workflow: a real gate

Put **Ask for approval** right before the node that acts, then an **IF/ELSE** node on its `allowed` output. Connect the acting node only to the `true` branch. Every other answer, including a timeout or an error, takes the other branch.

```
Start -> LLM (draft the email) -> VariantGate: Ask for approval -> IF allowed is true
                                                                  |- true  -> Send email -> VariantGate: Report outcome
                                                                  |- false -> Answer ("Not sent: {{reason}}")
```

## In an agent: a request, not a gate

In an Agent node or agent app, the model decides whether to call the tool, so it is an instruction, not a guarantee: a model can skip it. For actions that must never run unapproved, use a workflow with the IF/ELSE gate above.

## Privacy

See [PRIVACY.md](PRIVACY.md). In short: the tool sends what its parameters contain and your agent key to the VariantGate API, which stores the request and decision in your workspace.

## Development

```sh
pip install -r requirements.txt pytest
python -m pytest tests
```

`VARIANTGATE_API_URL` in the plugin process's environment points it at another VariantGate API, for local testing only.

Questions: support@variantgate.com
