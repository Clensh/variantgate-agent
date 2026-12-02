"""Records what an agent read before it asks.

The person deciding then sees that an email or a web page came just before
a request to move money. Every input but the person's own instruction counts
as untrusted unless your code vouches for it with ``trusted=True``. Untrusted
input only ever makes a request more cautious: no ``allow`` rule approves it
on its own.
"""

from typing import Optional

from .source_limits import MAX_EXCERPT_LENGTH, MAX_LABEL_LENGTH, clip, fewest, within_bytes
from .types import Source, SourceKind

_FALLBACK_LABELS: dict[SourceKind, str] = {
    "agent": "Another agent",
    "chat": "A chat message",
    "document": "A document",
    "email": "An email",
    "other": "Another input",
    "ticket": "A ticket",
    "tool": "A tool's output",
    "user": "The person's instruction",
    "web": "A web page",
}

_SourceList = list[Source]


class Sources:
    """The inputs an agent read, in the order it read them.

    Each method takes a label saying which input and, optionally, the part
    of its text that led to the request, and returns the ``Sources`` so calls
    chain. ``list()`` gives what ``ask`` takes as ``sources``.
    """

    def __init__(self) -> None:
        self._read: _SourceList = []

    def add(
        self,
        kind: SourceKind,
        label: str,
        text: Optional[str] = None,
        *,
        trusted: Optional[bool] = None,
    ) -> "Sources":
        """Records any input. Labels and excerpts too long are cut short."""
        vouched = kind == "user" if trusted is None else trusted
        source: Source = {
            "kind": kind,
            "label": clip(label, MAX_LABEL_LENGTH) or _FALLBACK_LABELS[kind],
            "trust": "trusted" if vouched else "untrusted",
        }
        excerpt = "" if text is None else clip(text, MAX_EXCERPT_LENGTH)
        if excerpt:
            source["excerpt"] = excerpt
        self._read.append(source)
        return self

    def user(
        self, text: str, label: str = _FALLBACK_LABELS["user"], *, trusted: bool = True
    ) -> "Sources":
        """The person's own instruction. Trusted unless you say otherwise."""
        return self.add("user", label, text, trusted=trusted)

    def email(
        self, label: str, text: Optional[str] = None, *, trusted: Optional[bool] = None
    ) -> "Sources":
        return self.add("email", label, text, trusted=trusted)

    def web(
        self, url: str, text: Optional[str] = None, *, trusted: Optional[bool] = None
    ) -> "Sources":
        """A web page or search result, labelled with its address."""
        return self.add("web", url, text, trusted=trusted)

    def document(
        self, name: str, text: Optional[str] = None, *, trusted: Optional[bool] = None
    ) -> "Sources":
        return self.add("document", name, text, trusted=trusted)

    def ticket(
        self, label: str, text: Optional[str] = None, *, trusted: Optional[bool] = None
    ) -> "Sources":
        return self.add("ticket", label, text, trusted=trusted)

    def chat(
        self, label: str, text: Optional[str] = None, *, trusted: Optional[bool] = None
    ) -> "Sources":
        """A chat message from someone other than the person."""
        return self.add("chat", label, text, trusted=trusted)

    def tool(
        self, name: str, output: Optional[str] = None, *, trusted: Optional[bool] = None
    ) -> "Sources":
        """What another tool returned, labelled with the tool's name."""
        return self.add("tool", name, output, trusted=trusted)

    def agent(
        self, name: str, text: Optional[str] = None, *, trusted: Optional[bool] = None
    ) -> "Sources":
        """A message from another agent."""
        return self.add("agent", name, text, trusted=trusted)

    def other(
        self, label: str, text: Optional[str] = None, *, trusted: Optional[bool] = None
    ) -> "Sources":
        return self.add("other", label, text, trusted=trusted)

    def list(self) -> _SourceList:
        """The inputs to send, fitted to what the API takes (see the README).

        At most ``MAX_SOURCES`` entries, the untrusted text and the person's
        own words kept first, and all excerpts together at most
        ``MAX_EXCERPT_BYTES``.
        """
        return within_bytes(fewest([source.copy() for source in self._read]))
