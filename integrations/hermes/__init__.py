"""VariantGate approvals for Hermes Agent.

A `pre_tool_call` hook sends each gated tool call (by default `terminal` and
`execute_code`) to a person in VariantGate and lets it run only after an
explicit yes. A missing key, an error, a no or no answer blocks the call.
"""

from __future__ import annotations

from typing import Any

from .gate import DEFAULT_TOOLS, DEFAULT_WAIT_SECONDS, Gate, NoKeyError, gated, wait_seconds

DEFAULT_AGENT = "Hermes Agent"
DEFAULT_API_URL = "https://api.variantgate.com"


def no_key(tool_name: str) -> str:
    return (
        f"Blocked: the VariantGate plugin has no agent key, so {tool_name} calls are not run. "
        "Make a key on the Agents page at https://variantgate.com/login and add it with "
        "`hermes plugins config variantgate` (or set VARIANTGATE_KEY)."
    )


def failed(error: BaseException) -> str:
    return (
        f"Blocked: VariantGate could not be asked ({type(error).__name__}: {error}). "
        "Nothing was run."
    )


def _secret(name: str) -> str:
    from agent.secret_scope import get_secret  # Hermes's own route for plugin secrets

    return (get_secret(name) or "").strip()


def client_for(ctx: Any) -> Any:
    """A VariantGate client with the key and settings Hermes holds for this plugin."""
    from variantgate import ApprovalClient

    key = _secret("VARIANTGATE_KEY")
    if not key:
        raise NoKeyError
    name = str(ctx.get_config("agent_name", default=DEFAULT_AGENT) or DEFAULT_AGENT)
    url = str(ctx.get_config("api_url", default=DEFAULT_API_URL) or DEFAULT_API_URL)
    return ApprovalClient(name[:200], api_url=url, key=key, environ={}, timeout=15.0)


def hook_for(ctx: Any, gate: Gate) -> Any:
    """The `pre_tool_call` callback. It never raises: Hermes skips a hook that does."""

    def before_tool(tool_name: str = "", args: Any = None, **call: Any) -> dict[str, str] | None:
        try:
            if not gated(tool_name, ctx.get_config("tools", default=list(DEFAULT_TOOLS))):
                return None
            wait = wait_seconds(ctx.get_config("wait_seconds", default=DEFAULT_WAIT_SECONDS))
            session = str(call.get("session_id") or call.get("task_id") or "")
            message = gate.decide(tool_name, args if isinstance(args, dict) else {}, session, wait)
        except NoKeyError:
            message = no_key(tool_name)
        except Exception as error:  # any failure must block, never skip the check
            message = failed(error)
        return None if message is None else {"action": "block", "message": message}

    return before_tool


def register(ctx: Any) -> None:
    gate = Gate(lambda: client_for(ctx))
    ctx.register_hook("pre_tool_call", hook_for(ctx, gate))
