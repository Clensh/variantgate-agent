from typing import Any

import pytest

from support import KEY, ApiTest
from variantgate import ApprovalApiError, ApprovalClient, PlanLockedError
from variantgate.plans import Step

PLAN: dict[str, Any] = {
    "after_untrusted": False,
    "declared_at": "2026-11-29T10:00:00Z",
    "goal": "Answer ticket 4411",
    "held": 0,
    "requests_before": 0,
    "run": "ticket-4411",
    "steps": [
        {"action": "crm.read", "used": 2},
        {"action": "email.send", "max": 1, "used": 1},
    ],
}
LOCKED = {"error": {"code": "plan_locked", "message": "this run already has a plan"}}
STEPS: list[Step] = ["crm.read", ("email.send", 1), {"action": "kb.*"}]


class RunPlans(ApiTest):
    def in_run(self, run: str = "ticket-4411") -> ApprovalClient:
        return ApprovalClient("bot", api_url=self.api.url, key=KEY, run=run, environ={})

    def test_declare_plan_puts_the_plan_of_the_clients_run(self) -> None:
        self.api.answer(PLAN, status=201)

        self.in_run().declare_plan("Answer ticket 4411", STEPS)

        call = self.last_call()
        assert (call.method, call.path) == ("PUT", "/v1/runs/ticket-4411/plan")
        assert call.body == {
            "goal": "Answer ticket 4411",
            "steps": [
                {"action": "crm.read"},
                {"action": "email.send", "max": 1},
                {"action": "kb.*"},
            ],
        }

    def test_declare_plan_uses_the_run_it_is_given(self) -> None:
        self.api.answer(PLAN, status=201)

        self.in_run("nightly").declare_plan("", ["crm.read"], run="job 7")

        assert self.last_call().path == "/v1/runs/job_7/plan"

    def test_a_second_different_plan_raises_plan_locked(self) -> None:
        self.api.answer(LOCKED, status=409)

        with pytest.raises(PlanLockedError):
            self.in_run().declare_plan("Anything", ["*"])

    def test_a_plan_without_a_run_is_refused_without_calling(self) -> None:
        with pytest.raises(ApprovalApiError):
            self.client.declare_plan("Answer it", ["crm.read"])

        assert self.api.calls == []

    def test_get_plan_reads_how_much_of_each_step_is_used(self) -> None:
        self.api.answer(PLAN)

        plan = self.in_run().get_plan()

        assert plan is not None
        assert [step["used"] for step in plan["steps"]] == [2, 1]

    def test_get_plan_reads_no_plan_as_none(self) -> None:
        self.api.answer({"error": {"code": "not_found", "message": "not found"}}, status=404)

        assert self.in_run().get_plan() is None

    def test_declare_plan_answers_none_on_a_server_older_than_run_plans(self) -> None:
        self.api.answer({"error": {"code": "not_found", "message": "not found"}}, status=404)

        assert self.in_run().declare_plan("Answer it", ["crm.read"]) is None
