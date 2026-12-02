# VariantGate approvals

A person approves what you do through VariantGate.

- Every shell command, file write and file edit you start waits until a person answers in their VariantGate inbox (or a rule they wrote answers for them). Calls run only after a yes.
- When a call is denied, the reason comes back as the tool's error. Do not try the same thing again in other words, split into smaller steps or through another tool. Tell the user what was denied and why, and ask how to go on.
- Before an action that reaches outside this machine without a shell command or file change (sending an email or message, a payment, a deploy or a deletion through another MCP server's tool), ask first with the `request_approval` tool of the `variantgate` server, wait with `check_approval`, and act only when `allowed` is `true`. The `asking-for-approval` skill has the details.
- Pending, denied, expired and withdrawn all mean: do not act.
