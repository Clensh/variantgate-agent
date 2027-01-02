# What does an approval hook return?

A synthetic shell call proposes `git push origin main`. A local reviewer simulates each decision. No push runs. These are VariantGate hook responses. Check separately that your agent loads the hook and respects a denial.

Select an agent to see the input, exit code, stdout and stderr. The refusal column covers four separate runs — denial, expiry, a paused workspace and an edit that permits only staging.

| Agent | No key | Refusal | Approved unchanged |
| --- | --- | --- | --- |
| [Amp](amp.md) | deny | deny | allow |
| [Claude Code](claude-code.md) | exit 2 | deny | allow |
| [Cline](cline.md) | cancel=true | cancel=true | cancel=false |
| [Codex](codex.md) | exit 2 | deny | context |
| [Copilot CLI](copilot.md) | deny | deny | silent |
| [Crush](crush.md) | exit 2 | deny | silent |
| [Cursor](cursor.md) | exit 2 | deny | allow |
| [Factory Droid](droid.md) | exit 2 | deny | silent |
| [Gemini CLI](gemini.md) | exit 2 | deny | allow |
| [goose](goose.md) | exit 2 | block | silent |
| [Kilo Code](kilo.md) | deny | deny | allow |
| [OpenCode](opencode.md) | deny | deny | allow |
| [Pi](pi.md) | deny | deny | allow |
| [Qwen Code](qwen-code.md) | exit 2 | deny | allow |

Exit 2 signals an error. On approval, `context` adds a note and `silent` returns no text. Both leave the agent’s own checks in place. Exit 0 alone never means permission.

[Run the comparison or try your own decision](../README.md). Regenerate these pages with `node examples/compare-hook/report.mjs` from the public clone.
