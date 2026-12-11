"""The API address a client may send its key to."""

from urllib.parse import urlsplit

from .errors import ConfigurationError

LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
"""Hosts where plain http is allowed, because the key never leaves the machine."""


def checked_api_url(url: str) -> str:
    """The address without a trailing slash, or an error if it would leak the key.

    The key travels in every call, so plain ``http://`` is refused except to
    this machine.
    """
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if parts.scheme == "https" and host:
        return url.rstrip("/")
    if parts.scheme == "http" and host in LOOPBACK_HOSTS:
        return url.rstrip("/")
    raise ConfigurationError(
        "The API address must start with https:// "
        "(plain http:// only to localhost), so the key is never sent unencrypted."
    )
