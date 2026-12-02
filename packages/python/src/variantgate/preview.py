"""Consequence previews: what an action will do, shown before a person decides.

The agent's code renders the email, prints the diff, dry-runs the SQL or
selects the records the action touches, and sends that with the request.
People see it beside checks that compare it with the rest of the request;
any disagreement keeps an ``allow`` rule from approving.

A preview is never cut to fit: a shortened diff or email would show the
person less than the action will do, so one that does not fit is refused
with the reason before anything is sent.
"""

from collections.abc import Mapping, Sequence
from typing import Any, Literal, Optional, TypedDict, Union

MAX_RECIPIENTS = 50
"""The most addresses in each of ``to``, ``cc`` and ``bcc``."""

MAX_PREVIEW_ROWS = 50
"""The most rows a records preview shows."""

MAX_PREVIEW_COLUMNS = 20
"""The most columns a records preview has."""

_LIMITS = {
    "address": 320,
    "body": 20_000,
    "cell": 500,
    "column": 100,
    "patch": 60_000,
    "plan": 10_000,
    "statement": 10_000,
    "subject": 500,
    "title": 200,
}

PreviewCell = Union[str, int, float, bool, None]
"""One cell of a records preview."""


class _EmailFields(TypedDict):
    kind: Literal["email"]
    to: Sequence[str]
    body: str


class EmailPreview(_EmailFields, total=False):
    """An email the action will send, rendered as it will go out."""

    subject: str
    cc: Sequence[str]
    bcc: Sequence[str]


class DiffPreview(TypedDict):
    """A code change, as a unified diff such as ``git diff`` prints."""

    kind: Literal["diff"]
    patch: str


class _SqlFields(TypedDict):
    kind: Literal["sql"]
    statement: str


class SqlPreview(_SqlFields, total=False):
    """A database statement, with what a dry run of it found."""

    rows_affected: int
    plan: str


class _RecordsFields(TypedDict):
    kind: Literal["records"]
    columns: Sequence[str]
    rows: Sequence[Sequence[PreviewCell]]


class RecordsPreview(_RecordsFields, total=False):
    """The records the action touches, as a small table."""

    title: str
    total: int


class _TextFields(TypedDict):
    kind: Literal["text"]
    body: str


class TextPreview(_TextFields, total=False):
    """Any other output, such as a chat message or a post, as plain text."""

    title: str


Preview = Union[EmailPreview, DiffPreview, SqlPreview, RecordsPreview, TextPreview]
"""What the action will do, in one of five kinds."""


def _text(field: str, text: Any, limit: int, required: bool = False) -> Optional[str]:
    if text is None:
        return f"`preview.{field}` is required" if required else None
    if not isinstance(text, str):
        return f"`preview.{field}` must be text"
    if required and not text.strip():
        return f"`preview.{field}` must not be empty"
    if len(text) > limit:
        return f"`preview.{field}` must be at most {limit} characters"
    return None


def _addresses(field: str, items: Optional[Sequence[str]], required: bool) -> Optional[str]:
    listed = list(items or [])
    if required and not listed:
        return f"`preview.{field}` must name at least one address"
    if len(listed) > MAX_RECIPIENTS:
        return f"`preview.{field}` may name at most {MAX_RECIPIENTS} addresses"
    return _first(_text(field, item, _LIMITS["address"], True) for item in listed)


def _count(field: str, count: Any) -> Optional[str]:
    whole = isinstance(count, int) and not isinstance(count, bool) and count >= 0
    if count is None or whole:
        return None
    return f"`preview.{field}` must be a whole number, 0 or more"


def _cell(cell: Any) -> Optional[str]:
    if isinstance(cell, str):
        return _text("rows", cell, _LIMITS["cell"])
    if cell is None or isinstance(cell, (bool, int, float)):
        return None
    return "`preview.rows` cells must be text, numbers, true/false or null"


def _row(row: Sequence[Any], width: int) -> Optional[str]:
    if len(row) != width:
        return "each row in `preview.rows` must have one cell per column"
    return _first(_cell(cell) for cell in row)


def _records(preview: Mapping[str, Any]) -> Optional[str]:
    columns = list(preview.get("columns") or [])
    rows = list(preview.get("rows") or [])
    total = preview.get("total")
    if not 1 <= len(columns) <= MAX_PREVIEW_COLUMNS:
        return f"`preview.columns` must have 1 to {MAX_PREVIEW_COLUMNS} names"
    if len(rows) > MAX_PREVIEW_ROWS:
        return f"`preview.rows` may show at most {MAX_PREVIEW_ROWS} rows"
    found = _first(
        [_text("columns", name, _LIMITS["column"], True) for name in columns]
        + [_text("title", preview.get("title"), _LIMITS["title"]), _count("total", total)]
        + [_row(row, len(columns)) for row in rows]
    )
    if found is None and total is not None and total < len(rows):
        return "`preview.total` must not be less than the rows shown"
    return found


def _first(problems: Any) -> Optional[str]:
    return next((problem for problem in problems if problem), None)


def preview_problem(preview: Mapping[str, Any]) -> Optional[str]:
    """Why the API would refuse ``preview``, or ``None`` when it fits."""
    get = preview.get
    kind = get("kind")
    if kind == "email":
        return _first(
            [
                _addresses("to", get("to"), True),
                _addresses("cc", get("cc"), False),
                _addresses("bcc", get("bcc"), False),
                _text("subject", get("subject"), _LIMITS["subject"]),
                _text("body", get("body"), _LIMITS["body"]),
            ]
        )
    if kind == "diff":
        return _text("patch", get("patch"), _LIMITS["patch"], True)
    if kind == "sql":
        return _first(
            [
                _text("statement", get("statement"), _LIMITS["statement"], True),
                _text("plan", get("plan"), _LIMITS["plan"]),
                _count("rows_affected", get("rows_affected")),
            ]
        )
    if kind == "records":
        return _records(preview)
    if kind == "text":
        return _first(
            [
                _text("title", get("title"), _LIMITS["title"]),
                _text("body", get("body"), _LIMITS["body"], True),
            ]
        )
    return "`preview.kind` must be email, diff, sql, records or text"
