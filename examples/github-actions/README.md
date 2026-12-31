# Try a manual approval in GitHub Actions

[Try a real phone decision on your own machine](https://github.com/Clensh/variantgate-approval#try-a-phone-approval-without-github-minutes)
before adding a GitHub secret. The same approval step can stop a greeting
locally with Node 24.

[approval.yml](approval.yml) asks before printing one line. It runs only on
manual dispatch, checks out no code and requests no GitHub token permissions.
The runner waits for up to two minutes for a decision. A run uses runner
minutes and one VariantGate request if the request reaches the inbox.
[Try six cases locally](https://variantgate.com/docs/integrations/github-actions?utm_source=github&utm_medium=example&utm_campaign=actions_trial#local)
if you want to avoid runner usage.

1. [Open a workspace](https://variantgate.com/login?from=actions-trial&utm_source=github&utm_medium=example&utm_campaign=actions_trial).
   Under Agents, make a dedicated key with no matching rules. Keep the inbox open.
2. In a trusted test repository, add the key as an Actions repository secret
   named `VARIANTGATE_KEY`. Never paste it into the workflow.
3. Review the [pinned action](https://github.com/Clensh/variantgate-approval/tree/7e9c83655e49ede0d1774195f3c40ea06911fa45).
   Commit the file as `.github/workflows/approval.yml` on the default branch.
4. Under **Actions → Try an approval → Run workflow**, select that branch.
   Match the run link and attempt in the inbox. Deny the request. The job
   should fail and **Print the greeting** should be skipped.
5. Start another run and approve the new request. Only this run should print
   `Hello from VariantGate!` in the last step.

No button? Check the [manual workflow requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).
No request? Check the secret name, action policy and job log. A failed
job alone doesn't prove the denial worked. Look for the denied request in
the inbox and a skipped greeting in GitHub. Remove the workflow and secret
and revoke the test key when finished.
