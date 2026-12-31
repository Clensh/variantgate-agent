"""Review a paused Agno tool call that takes a single record identifier."""

import re
from collections.abc import Callable
from typing import Protocol

from agno.run.requirement import RunRequirement
from variantgate import Decision, is_allowed, is_changed


class Reviewer(Protocol):
    def wait_for_approval(self, action: str, summary: str, *, ttl_seconds: int) -> Decision: ...


def _snapshot(requirement: RunRequirement, tool: str, argument: str) -> tuple[str, str]:
    call = requirement.tool_execution
    if (
        not requirement.needs_confirmation
        or not call
        or call.tool_name != tool
        or not call.tool_call_id
        or call.toolkit
        or requirement.member_agent_id
        or call.parent_tool_call_id
        or call.pause_source
        or call.approval_type
        or requirement.needs_external_execution
        or requirement.needs_user_input
        or requirement.needs_user_feedback
        or requirement.needs_url_action
        or not call.tool_args
        or set(call.tool_args) != {argument}
    ):
        raise ValueError("Expected one pending tool confirmation with a single ID argument")
    record = call.tool_args[argument]
    for field in (tool, argument, record):
        if type(field) is not str or not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}", field):
            raise ValueError("Expected a short identifier")
    return call.tool_call_id, f"Run {tool} with {argument}={record}"


def review_record(
    requirement: RunRequirement, *, client: Reviewer, tool: str, argument: str, action: str
) -> bool:
    """Resolve one confirmation in place. On ValueError discard the run without resuming."""
    original = _snapshot(requirement, tool, argument)
    _, summary = original
    try:
        decision = client.wait_for_approval(action, summary, ttl_seconds=120)
        approved = (
            is_allowed(decision)
            and not is_changed(decision)
            and decision.get("action") == action
            and decision.get("summary") == summary == decision.get("approved_summary")
        )
    except Exception:
        # Keep network errors and decision details out of the model's context.
        approved = False
    if _snapshot(requirement, tool, argument) != original:
        raise ValueError("Call changed during review. Discard this run.")
    if approved:
        confirm: Callable[[], None] = requirement.confirm
        confirm()
    else:
        requirement.reject("No unchanged approval. Do not retry.")
    return approved
