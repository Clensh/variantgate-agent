"""A client for one agent key."""

import contextlib
import math
import os
import time
from collections.abc import Mapping, Sequence
from typing import Any, Callable, Optional, TypeVar
from urllib.parse import quote

from . import _http
from ._address import checked_api_url
from .cancel_window import in_cancel_window, kept_window, parse_time, window_ends
from .errors import (
    ApprovalApiError,
    ChangedApprovalError,
    ConfigurationError,
    NotApprovedError,
)
from .guard import RequireApproval
from .mandate import MandateAnswer, request_mandate
from .on_behalf import declare_on_behalf, get_on_behalf
from .plans import Step, declare_plan, get_plan
from .preview import Preview, preview_problem
from .run_links import link_run
from .runs import run_id
from .types import Amount, Decision, Outcome, Source, is_allowed, is_changed

DEFAULT_API_URL = "https://api.variantgate.com"
"""Where the hosted service lives. ``VARIANTGATE_API_URL`` overrides it."""

MAX_WAIT_SECONDS = 30
"""The longest the API holds one call open while waiting for a decision."""

DEFAULT_TTL_SECONDS = 15 * 60
NOT_DONE_AS_CHANGED = (
    "not done: the approval changed the request, and this agent can only do what it asked"
)
"""How long a request stays open unless it says otherwise."""

MAX_NOTE = 2000
"""The longest outcome note the API takes, in characters."""

CONFLICT = 409

T = TypeVar("T")


class ApprovalClient:
    """Asks a person through the approvals API before an agent acts.

    Every argument may be left out: ``api_url`` defaults to
    ``$VARIANTGATE_API_URL`` (or the hosted service), ``key`` to
    ``$VARIANTGATE_KEY`` and ``agent`` to ``$VARIANTGATE_AGENT`` (or
    ``"agent"``), and ``run`` to ``$VARIANTGATE_RUN``: the run (one agent
    session, such as a CI job) every request belongs to unless it names
    another. A person can stop a run; asking in it then raises
    ``RunStoppedError``. ``timeout`` is how long, in seconds, to wait for the API to
    answer on top of any time it is asked to wait for a person.
    """

    def __init__(
        self,
        agent: Optional[str] = None,
        *,
        api_url: Optional[str] = None,
        key: Optional[str] = None,
        run: Optional[str] = None,
        timeout: float = 15.0,
        environ: Optional[Mapping[str, str]] = None,
        now: Callable[[], float] = time.time,
    ) -> None:
        env = os.environ if environ is None else environ
        found_key = key or env.get("VARIANTGATE_KEY")
        if not found_key:
            raise ConfigurationError("Set VARIANTGATE_KEY, or pass key= to the client.")
        url = api_url or env.get("VARIANTGATE_API_URL") or DEFAULT_API_URL
        self.api_url = checked_api_url(url)
        self.agent = agent or env.get("VARIANTGATE_AGENT") or "agent"
        self.run = run_id(run) or run_id(env.get("VARIANTGATE_RUN"))
        self.timeout = timeout
        self._key = found_key
        self._now = now

    def __repr__(self) -> str:
        return f"ApprovalClient(agent={self.agent!r}, api_url={self.api_url!r})"

    def ask(
        self,
        action: str,
        summary: str,
        *,
        agent: Optional[str] = None,
        amount: Optional[Amount] = None,
        currency: Optional[str] = None,
        details: Optional[dict[str, Any]] = None,
        mandate: Optional[dict[str, Any]] = None,
        preview: Optional[Preview] = None,
        run: Optional[str] = None,
        sources: Optional[Sequence[Source]] = None,
        ttl_seconds: Optional[int] = None,
        wait_seconds: int = 0,
    ) -> Decision:
        """Asks for approval. With ``wait_seconds``, waits up to 30 s for a decision.

        ``sources`` lists what the agent read before asking, at most 10;
        ``Sources`` builds it. ``run`` defaults to the client's; characters
        other than letters, digits, ``.``, ``_``, ``:`` and ``-`` become
        ``_``, and it is cut to 200. Raises ``RunStoppedError`` when a person
        stopped the run. ``preview`` shows what the action will do (the
        rendered email, the diff, the SQL and its dry-run row count, the
        records it touches); one over the API's limits raises
        ``ApprovalApiError`` (``invalid_request``) before anything is sent.
        """
        problem = None if preview is None else preview_problem(preview)
        if problem:
            raise ApprovalApiError(problem, "invalid_request", 422)
        body = {
            "action": action,
            "agent": agent or self.agent,
            "amount": amount,
            "currency": currency,
            "details": details,
            "mandate": mandate,
            "preview": None if preview is None else dict(preview),
            # Left out when there is none: the API refuses fields it does not know.
            "run": run_id(run) or self.run,
            "sources": None if sources is None else list(sources),
            "summary": summary,
            "ttl_seconds": ttl_seconds,
            "wait_seconds": wait_seconds,
        }
        return self._call("POST", "/v1/requests", body, wait_seconds)

    def request_mandate(self, action: str, summary: str, **terms: Any) -> MandateAnswer:
        """Asks up front for a bounded run of one action; see ``mandate.request_mandate``."""
        return request_mandate(self, action, summary, **terms)

    def declare_plan(
        self, goal: str, steps: Sequence[Step], run: Optional[str] = None
    ) -> Optional[dict[str, Any]]:
        """Declares what the run will do, before it reads anything from outside; see ``plans``."""
        return declare_plan(self, goal, steps, run)

    def get_plan(self, run: Optional[str] = None) -> Optional[dict[str, Any]]:
        """The run's plan with how much of each step is used, or None."""
        return get_plan(self, run)

    def declare_on_behalf(
        self, parties: Sequence[str], label: str = "", run: Optional[str] = None
    ) -> Optional[dict[str, Any]]:
        """Declares whom the run works for, before it reads anything outside; see ``on_behalf``."""
        return declare_on_behalf(self, parties, label, run)

    def get_on_behalf(self, run: Optional[str] = None) -> Optional[dict[str, Any]]:
        """Whom the run works for, or None."""
        return get_on_behalf(self, run)

    def link_run(self, run: str, parent: str) -> Optional[dict[str, Any]]:
        """Links sub-agent run ``run`` below ``parent``; see ``run_links``."""
        return link_run(self, run, parent)

    def check(self, request_id: str, wait_seconds: int = 0) -> Decision:
        """Reads a request, waiting up to ``wait_seconds`` for a decision."""
        query = f"?wait_seconds={wait_seconds}" if wait_seconds > 0 else ""
        return self._call("GET", f"{_path(request_id)}{query}", None, wait_seconds)

    def withdraw(self, request_id: str) -> Decision:
        """Takes back a request nobody has decided yet, or an approval still in
        its cancel window."""
        return self._call("POST", f"{_path(request_id)}/withdraw", None, 0)

    def report_outcome(
        self, request_id: str, outcome: Outcome, note: Optional[str] = None
    ) -> Decision:
        """Says how an approved action went. Once per request.

        A note longer than the API takes is cut short rather than refused.
        """
        body = {"note": None if note is None else note[:MAX_NOTE], "outcome": outcome}
        return self._call("POST", f"{_path(request_id)}/outcome", body, 0)

    def wait(self, decision: Decision, timeout: Optional[float] = None) -> Decision:
        """Waits until the request is decided, or the time is up.

        ``timeout`` is in seconds and defaults to the request's expiry. A
        request still pending at the end is withdrawn, so nobody approves it
        after the agent has stopped listening. An approval in a cancel window
        is waited out too, until ``allowed`` turns true or it is cancelled;
        one still in its window when ``timeout`` is up is withdrawn the same
        way, so it does not go ahead after the agent stopped waiting for it.
        """
        deadline = math.inf if timeout is None else self._now() + timeout
        # Read once: a time that cannot be read must not move the end along.
        expires = _expiry(decision.get("expires_at"), self._now())
        latest = decision
        while True:
            pending = latest.get("status") == "pending"
            if not (pending or in_cancel_window(latest)):
                return latest
            until = expires if pending else window_ends(latest)
            left = min(until, deadline) - self._now()
            if left <= 0:
                return self._withdraw_if_open(latest)
            # Infinite while only the API can say a window is over.
            wait = MAX_WAIT_SECONDS if math.isinf(left) else math.ceil(left)
            latest = self.check(latest["id"], min(wait, MAX_WAIT_SECONDS))

    def wait_for_approval(
        self,
        action: str,
        summary: str,
        *,
        timeout: Optional[float] = None,
        accept_changes: bool = False,
        **request: Any,
    ) -> Decision:
        """Asks, waits, and returns the decision only if it allows acting.

        Raises ``NotApprovedError`` for anything but an approval,
        ``RunStoppedError`` when a person stopped the run, and
        ``ApprovalApiError`` when the API cannot be asked. An approval of a
        changed version raises ``ChangedApprovalError`` and is recorded as not
        done, unless ``accept_changes`` says the code acts on
        ``approved_summary`` and ``approved_amount``. Takes the same keyword
        arguments as ``ask``.
        """
        asked = self.ask(action, summary, wait_seconds=MAX_WAIT_SECONDS, **request)
        decision = self.wait(asked, timeout)
        if not is_allowed(decision):
            raise NotApprovedError(decision)
        if is_changed(decision) and not accept_changes:
            with contextlib.suppress(ApprovalApiError):
                self.report_outcome(decision["id"], "failed", NOT_DONE_AS_CHANGED)
            raise ChangedApprovalError(decision)
        return decision

    def guard(
        self,
        act: Callable[[], T],
        action: str,
        summary: str,
        *,
        timeout: Optional[float] = None,
        accept_changes: bool = False,
        **request: Any,
    ) -> T:
        """Runs ``act`` only on an approval, then reports how it went.

        The outcome is ``succeeded``, with what ``act`` returned when that is
        a string, or ``failed`` with the error. When ``act`` raises, its error
        is raised even if reporting the failure did not work.
        """
        decision = self.wait_for_approval(
            action, summary, timeout=timeout, accept_changes=accept_changes, **request
        )
        try:
            result = act()
        except BaseException as error:
            self.report_failure(decision["id"], error)
            raise
        note = result if isinstance(result, str) else None
        self.report_outcome(decision["id"], "succeeded", note)
        return result

    def report_failure(self, request_id: str, error: BaseException) -> None:
        """Records that an approved action failed, ignoring any error doing so."""
        with contextlib.suppress(ApprovalApiError):
            self.report_outcome(request_id, "failed", str(error) or type(error).__name__)

    def require_approval(self, action: Any, summary: Any, **request: Any) -> RequireApproval:
        """A decorator or ``with`` block that runs only on an approval.

        See ``variantgate.require_approval``.
        """
        return RequireApproval(lambda: self, action, summary, **request)

    def _withdraw_if_open(self, decision: Decision) -> Decision:
        try:
            return kept_window(self.withdraw(decision["id"]), decision)
        except ApprovalApiError as error:
            if error.status == CONFLICT:
                return self.check(decision["id"])
            raise

    def _call(self, method: str, path: str, body: Optional[dict[str, Any]], wait: int) -> Decision:
        sent = None if body is None else {k: v for k, v in body.items() if v is not None}
        url = f"{self.api_url}{path}"
        return _http.call(url, self._key, method, sent, self.timeout + wait)


def _path(request_id: str) -> str:
    return f"/v1/requests/{quote(request_id, safe='')}"


def _expiry(text: Any, now: float) -> float:
    """When a request expires, as a timestamp. Unreadable means the default TTL."""
    at = parse_time(text)
    return now + DEFAULT_TTL_SECONDS if at is None else at
