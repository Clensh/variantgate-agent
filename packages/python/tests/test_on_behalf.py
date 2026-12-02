from typing import Any

import pytest

from support import KEY, ApiTest
from variantgate import ApprovalApiError, ApprovalClient, OnBehalfLockedError

LOCK: dict[str, Any] = {
    "after_untrusted": False,
    "declared_at": "2026-12-02T10:00:00Z",
    "held": 0,
    "label": "Ana Lopez, ticket 4411",
    "parties": ["ana@example.com", "cus_8812"],
    "requests_before": 0,
    "run": "ticket-4411",
}
LOCKED = {"error": {"code": "on_behalf_locked", "message": "this run already works for someone"}}
PARTIES = ["ana@example.com", "cus_8812"]


class OnBehalfLocks(ApiTest):
    def in_run(self, run: str = "ticket-4411") -> ApprovalClient:
        return ApprovalClient("bot", api_url=self.api.url, key=KEY, run=run, environ={})

    def test_declare_on_behalf_puts_the_lock_of_the_clients_run(self) -> None:
        self.api.answer(LOCK, status=201)

        self.in_run().declare_on_behalf(PARTIES, label="Ana Lopez, ticket 4411")

        call = self.last_call()
        assert (call.method, call.path) == ("PUT", "/v1/runs/ticket-4411/on-behalf-of")
        assert call.body == {"label": "Ana Lopez, ticket 4411", "parties": PARTIES}

    def test_declare_on_behalf_uses_the_run_it_is_given(self) -> None:
        self.api.answer(LOCK, status=201)

        self.in_run("nightly").declare_on_behalf(PARTIES, run="job 7")

        assert self.last_call().path == "/v1/runs/job_7/on-behalf-of"

    def test_a_second_different_lock_raises_on_behalf_locked(self) -> None:
        self.api.answer(LOCKED, status=409)

        with pytest.raises(OnBehalfLockedError):
            self.in_run().declare_on_behalf(["someone@else.org"])

    def test_a_lock_without_a_run_is_refused_without_calling(self) -> None:
        with pytest.raises(ApprovalApiError):
            self.client.declare_on_behalf(PARTIES)

    def test_one_string_instead_of_a_list_is_refused_without_calling(self) -> None:
        with pytest.raises(ApprovalApiError):
            self.in_run().declare_on_behalf("ana@example.com")

    def test_an_older_server_answers_none(self) -> None:
        self.api.answer({"error": {"code": "not_found", "message": "no"}}, status=404)

        assert self.in_run().declare_on_behalf(PARTIES) is None

    def test_get_on_behalf_reads_the_lock_back(self) -> None:
        self.api.answer(LOCK)

        lock = self.in_run().get_on_behalf()

        assert self.last_call().method == "GET"
        assert lock is not None
        assert lock["parties"] == PARTIES
