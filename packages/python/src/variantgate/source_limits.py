"""Fits a list of inputs into what the API takes.

At most ``MAX_SOURCES`` entries, and excerpts small enough that the request
stays well inside the API's body limit. What is kept is chosen so the person
deciding still sees the untrusted text that could have steered the agent,
and the person's own words it can be compared with.
"""

import re

from .types import Source

MAX_SOURCES = 10
"""The most inputs one request may list."""

MAX_LABEL_LENGTH = 200
"""The longest label the API takes, in characters."""

MAX_EXCERPT_LENGTH = 2000
"""The longest excerpt the API takes, in characters."""

MAX_EXCERPT_BYTES = 32_000
"""The most UTF-8 bytes all excerpts of one request take together."""

_CUT_MARK = "…"
_CUT_MARK_BYTES = 3
# A lone half of a surrogate pair is not text the API can read.
_SURROGATE = re.compile("[\ud800-\udfff]")


def clip(text: str, limit: int) -> str:
    """Trims ``text`` and cuts it to at most ``limit`` characters, ending in "…"."""
    trimmed = _SURROGATE.sub("�", text).strip()
    if len(trimmed) <= limit:
        return trimmed
    return trimmed[: limit - 1].rstrip() + _CUT_MARK


def utf8_length(text: str) -> int:
    """The length of ``text`` in UTF-8 bytes."""
    return len(text.encode("utf-8"))


def clip_bytes(text: str, max_bytes: int) -> str:
    """Cuts ``text`` to at most ``max_bytes`` UTF-8 bytes, ending in "…".

    Empty when not even one character fits.
    """
    if utf8_length(text) <= max_bytes:
        return text
    # A character cut in half at the end is dropped by "ignore".
    head = text.encode("utf-8")[: max(0, max_bytes - _CUT_MARK_BYTES)]
    trimmed = head.decode("utf-8", "ignore").rstrip()
    return trimmed + _CUT_MARK if trimmed else ""


def _untrusted(source: Source) -> bool:
    return source.get("trust") == "untrusted"


def _keep_rank(source: Source) -> int:
    """Lower is kept first: untrusted text, then trusted text, then labels."""
    if not source.get("excerpt"):
        return 2
    return 0 if _untrusted(source) else 1


def _folded_entry(folded: list[Source]) -> Source:
    """One entry standing for ``folded``: their texts, untrusted first."""
    ordered = [s for s in folded if _untrusted(s)] + [s for s in folded if not _untrusted(s)]
    lines = [
        f"{source['label']}: {source['excerpt']}" if source.get("excerpt") else source["label"]
        for source in ordered
    ]
    return {
        "excerpt": clip("\n".join(lines), MAX_EXCERPT_LENGTH),
        "kind": "other",
        "label": f"{len(folded)} more inputs",
        "trust": "untrusted" if any(map(_untrusted, folded)) else "trusted",
    }


def fewest(sources: list[Source]) -> list[Source]:
    """At most ``MAX_SOURCES`` entries.

    With more, ``MAX_SOURCES - 1`` are kept as they are, in the order read:
    untrusted inputs with text first, then trusted ones with text, then the
    rest, newest first within each. The others become one entry first in
    the list.
    """
    if len(sources) <= MAX_SOURCES:
        return sources
    by_priority = sorted(range(len(sources)), key=lambda at: (_keep_rank(sources[at]), -at))
    kept = set(by_priority[: MAX_SOURCES - 1])
    folded = [source for at, source in enumerate(sources) if at not in kept]
    return [_folded_entry(folded), *(s for at, s in enumerate(sources) if at in kept)]


def within_bytes(sources: list[Source]) -> list[Source]:
    """Shortens excerpts until together they take at most ``MAX_EXCERPT_BYTES``.

    Trusted excerpts are shortened first, then untrusted ones, oldest first.
    """
    fitted = [source.copy() for source in sources]
    excess = sum(utf8_length(s.get("excerpt", "")) for s in fitted) - MAX_EXCERPT_BYTES
    order = sorted(range(len(fitted)), key=lambda at: (_untrusted(fitted[at]), at))
    for at in order:
        excerpt = fitted[at].get("excerpt", "")
        if excess > 0 and excerpt:
            excess -= _shorten(fitted[at], excerpt, excess)
    return fitted


def _shorten(source: Source, excerpt: str, excess: int) -> int:
    """Cuts one excerpt by up to ``excess`` bytes; answers how many it cut."""
    before = utf8_length(excerpt)
    cut = clip_bytes(excerpt, max(0, before - excess))
    if cut:
        source["excerpt"] = cut
    else:
        del source["excerpt"]
    return before - utf8_length(cut)
