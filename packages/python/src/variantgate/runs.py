"""Run ids: one id for one agent session, such as a CI job or a conversation.

Every request made with it shows in one timeline, and a person can stop the
run, which denies everything waiting in it and refuses anything it asks
afterwards.
"""

import re
from typing import Any, Optional

MAX_RUN_LENGTH = 200
"""The longest run id the API accepts."""

_NOT_ALLOWED = re.compile(r"[^A-Za-z0-9._:-]")


def run_id(value: Any) -> Optional[str]:
    """``value`` as a run id the API accepts, or ``None`` when nothing is left.

    Each character the API does not accept becomes ``_``, and the id is cut
    to 200 characters.
    """
    if not isinstance(value, str):
        return None
    cleaned = _NOT_ALLOWED.sub("_", value.strip())[:MAX_RUN_LENGTH]
    return cleaned or None
