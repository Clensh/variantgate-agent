"""Ask a person before your agent acts.

A small client for the VariantGate approvals API. It reads
``VARIANTGATE_API_URL`` and ``VARIANTGATE_KEY`` from the environment and
fails closed: an error, a timeout, or any answer but an approval means the
action does not happen.
"""

from typing import Any, Optional

from ._version import __version__
from .cancel_window import in_cancel_window
from .client import DEFAULT_API_URL, MAX_WAIT_SECONDS, ApprovalClient
from .errors import (
    ApprovalApiError,
    ChangedApprovalError,
    ConfigurationError,
    NotApprovedError,
    OnBehalfLockedError,
    OutOfScopeError,
    PlanLockedError,
    RunLinkedError,
    RunStoppedError,
    VariantGateError,
    approved_version,
    describe,
)
from .guard import Approved, RequireApproval
from .mandate import MandateAnswer, is_granted
from .preview import (
    DiffPreview,
    EmailPreview,
    Preview,
    RecordsPreview,
    SqlPreview,
    TextPreview,
    preview_problem,
)
from .receipts import (
    RECEIPT_LEEWAY_SECONDS,
    ReceiptClaims,
    ReceiptError,
    canonical_json,
    details_digest,
    verify_receipt,
)
from .source_limits import MAX_SOURCES
from .sources import Sources
from .types import (
    Approval,
    Decision,
    MandateView,
    Outcome,
    Source,
    SourceKind,
    Status,
    is_allowed,
    is_changed,
)
from .webhooks import WEBHOOK_TOLERANCE_SECONDS, WebhookVerificationError, verify_webhook

__all__ = [
    "DEFAULT_API_URL",
    "MAX_SOURCES",
    "MAX_WAIT_SECONDS",
    "RECEIPT_LEEWAY_SECONDS",
    "WEBHOOK_TOLERANCE_SECONDS",
    "Approval",
    "ApprovalApiError",
    "ApprovalClient",
    "Approved",
    "ChangedApprovalError",
    "ConfigurationError",
    "Decision",
    "DiffPreview",
    "EmailPreview",
    "MandateAnswer",
    "MandateView",
    "NotApprovedError",
    "OnBehalfLockedError",
    "OutOfScopeError",
    "Outcome",
    "PlanLockedError",
    "Preview",
    "ReceiptClaims",
    "ReceiptError",
    "RecordsPreview",
    "RequireApproval",
    "RunLinkedError",
    "RunStoppedError",
    "Source",
    "SourceKind",
    "Sources",
    "SqlPreview",
    "Status",
    "TextPreview",
    "VariantGateError",
    "WebhookVerificationError",
    "__version__",
    "approved_version",
    "canonical_json",
    "describe",
    "details_digest",
    "in_cancel_window",
    "is_allowed",
    "is_changed",
    "is_granted",
    "preview_problem",
    "require_approval",
    "verify_receipt",
    "verify_webhook",
]


def require_approval(
    action: Any, summary: Any, *, agent: Optional[str] = None, **request: Any
) -> RequireApproval:
    """Runs the wrapped code only after an explicit approval.

    Use it as a decorator or a ``with`` block. The client is made from the
    environment when the code runs, not when it is imported. Anything but an
    approval raises ``NotApprovedError`` and the code does not run. So does an
    approval of a changed version (``ChangedApprovalError``), unless a ``with``
    block passes ``accept_changes=True`` and acts on ``approved.decision``'s
    ``approved_summary`` and ``approved_amount``.
    """
    return RequireApproval(lambda: ApprovalClient(agent), action, summary, **request)
