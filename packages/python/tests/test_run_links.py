import pytest

from support import ApiTest
from variantgate import ApprovalApiError, RunLinkedError

LINKED = {
    "depth": 1,
    "family": 2,
    "parent": "ticket-4411",
    "root": "ticket-4411",
    "run": "ticket-4411.research",
}


class SubAgentRuns(ApiTest):
    def test_link_run_puts_the_parent_of_the_sub_agents_run(self) -> None:
        self.api.answer(LINKED, status=201)

        linked = self.client.link_run("ticket-4411.research", "ticket-4411")

        call = self.last_call()
        assert (call.method, call.path) == ("PUT", "/v1/runs/ticket-4411.research/parent")
        assert call.body == {"parent": "ticket-4411"}
        assert linked == LINKED

    def test_run_ids_are_sent_as_the_api_accepts_them(self) -> None:
        self.api.answer(LINKED, status=201)

        self.client.link_run("job 7/research", "job 7")

        assert self.last_call().path == "/v1/runs/job_7_research/parent"
        assert self.last_call().body == {"parent": "job_7"}

    def test_a_second_different_parent_raises_run_linked(self) -> None:
        self.api.answer({"error": {"code": "run_linked", "message": "linked"}}, status=409)

        with pytest.raises(RunLinkedError):
            self.client.link_run("sub", "other")

    def test_an_answer_that_is_not_an_object_is_refused(self) -> None:
        self.api.answer([1, 2], status=201)

        with pytest.raises(ApprovalApiError, match="not an object"):
            self.client.link_run("sub", "parent")

    def test_link_run_answers_none_on_a_server_older_than_sub_agent_runs(self) -> None:
        self.api.answer({"error": {"code": "not_found", "message": "not found"}}, status=404)

        assert self.client.link_run("sub", "top") is None

    def test_an_empty_run_id_is_refused_without_calling(self) -> None:
        with pytest.raises(ApprovalApiError):
            self.client.link_run("  ", "top")

        assert self.api.calls == []
