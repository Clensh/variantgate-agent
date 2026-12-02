"""``require_approval``: code that runs only after a person says yes.

It works as a decorator, on plain and ``async`` functions, and as a ``with``
block. Any field may be a function of the decorated function's arguments,
so the summary can name the real values::

    @require_approval(
        "payment.refund",
        lambda order: f"Refund {order.total} EUR to {order.email}",
        amount=lambda order: order.total,
        currency="EUR",
    )
    def refund(order): ...
"""

import asyncio
import functools
import inspect
import threading
from typing import TYPE_CHECKING, Any, Callable, Optional, TypeVar, cast

from .types import Decision

if TYPE_CHECKING:
    from types import TracebackType

    from .client import ApprovalClient

F = TypeVar("F", bound=Callable[..., Any])


class Approved:
    """An approval being acted on inside a ``with`` block.

    Set ``note`` to say, for the record, what was done.
    """

    def __init__(self, decision: Decision) -> None:
        self.decision = decision
        self.id = decision["id"]
        self.note: Optional[str] = None


class RequireApproval:
    """Asks before the code it wraps runs. Made by ``require_approval``."""

    def __init__(
        self,
        client: "Callable[[], ApprovalClient]",
        action: Any,
        summary: Any,
        *,
        timeout: Optional[float] = None,
        accept_changes: bool = False,
        **request: Any,
    ) -> None:
        self._client = client
        self._fields: dict[str, Any] = {"action": action, "summary": summary, **request}
        self._timeout = timeout
        # Only a ``with`` block can see what was approved, so only it can act
        # on a changed version; a decorated function always does what it asked.
        self._accept_changes = accept_changes
        self._open = threading.local()

    def __call__(self, func: F) -> F:
        if self._accept_changes:
            raise TypeError(
                "accept_changes works only in a `with` block, which can read what was approved"
            )
        if inspect.iscoroutinefunction(func):
            return cast("F", self._wrap_async(func))

        @functools.wraps(func)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            client = self._client()
            fields = self._resolve(args, kwargs)
            return client.guard(lambda: func(*args, **kwargs), timeout=self._timeout, **fields)

        return cast("F", wrapper)

    def _wrap_async(self, func: Callable[..., Any]) -> Callable[..., Any]:
        @functools.wraps(func)
        async def wrapper(*args: Any, **kwargs: Any) -> Any:
            client = self._client()
            fields = self._resolve(args, kwargs)
            decision = await asyncio.to_thread(
                client.wait_for_approval, timeout=self._timeout, **fields
            )
            try:
                result = await func(*args, **kwargs)
            except BaseException as error:
                await asyncio.to_thread(client.report_failure, decision["id"], error)
                raise
            note = result if isinstance(result, str) else None
            await asyncio.to_thread(client.report_outcome, decision["id"], "succeeded", note)
            return result

        return wrapper

    def __enter__(self) -> Approved:
        client = self._client()
        decision = client.wait_for_approval(
            timeout=self._timeout, accept_changes=self._accept_changes, **self._resolve((), {})
        )
        approved = Approved(decision)
        self._stack().append((client, approved))
        return approved

    def __exit__(
        self,
        kind: "Optional[type[BaseException]]",
        error: Optional[BaseException],
        trace: "Optional[TracebackType]",
    ) -> None:
        client, approved = self._stack().pop()
        if error is None:
            client.report_outcome(approved.id, "succeeded", approved.note)
        else:
            client.report_failure(approved.id, error)

    def _stack(self) -> "list[Any]":
        if not hasattr(self._open, "stack"):
            self._open.stack = []
        stack: list[Any] = self._open.stack
        return stack

    def _resolve(self, args: Any, kwargs: dict[str, Any]) -> dict[str, Any]:
        """The request, with every field that is a function called on the arguments."""
        return {
            name: value(*args, **kwargs) if callable(value) else value
            for name, value in self._fields.items()
        }
