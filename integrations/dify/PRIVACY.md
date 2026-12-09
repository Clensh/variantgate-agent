# Privacy policy: VariantGate plugin for Dify

This plugin sends approval requests from your Dify workflow or agent to the VariantGate API (`https://api.variantgate.com`), operated by VariantGate.

## What is sent

When the **Ask for approval** tool runs, it sends:

- the action name, summary and optional details, amount and currency that your workflow or model fills in;
- the agent name you set in the plugin's credentials (default "Dify");
- your VariantGate agent key, to identify your workspace.

When the **Report outcome** tool runs, it sends the request id, "succeeded" or "failed", and an optional note.

Write the summary and details as you would for a colleague: they are stored in your VariantGate workspace and shown to the people who decide, in the web inbox and in the notifications your workspace turned on (email, Slack, Microsoft Teams, Discord, Telegram, browser push). Push notifications carry only the agent name, the action and a link, never the summary or details.

## What is stored

VariantGate stores each request, its decision and its outcome in your workspace, so your team has a record of what was asked and who decided. Workspace owners can delete the workspace and its records at any time in Settings. The plugin itself stores nothing; Dify keeps the agent key encrypted with its other tool credentials.

## What is not collected

The plugin collects nothing else from Dify: no conversation history, files, knowledge bases or user details beyond what the tool's parameters contain. It contacts no service other than the VariantGate API.

## More

VariantGate's full privacy policy: https://variantgate.com/privacy
Questions: support@variantgate.com
