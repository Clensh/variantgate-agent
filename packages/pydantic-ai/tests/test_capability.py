"""What a real agent does with each answer VariantGate can give."""

from support import ANA, FakeApprovals, Shop, answer, gate


def test_an_approved_call_runs_and_is_recorded_as_succeeded() -> None:
    approvals = FakeApprovals(answer())
    shop = Shop()

    result = shop.agent(gate(approvals), ("send_invoice", ANA)).run_sync("invoice ana")

    assert shop.sent == ["ana@example.com"]
    assert result.output == "sent to ana@example.com"
    assert approvals.outcomes == [("req_1", "succeeded", None)]


def test_a_denied_call_never_runs_and_the_model_reads_why() -> None:
    approvals = FakeApprovals(answer(status="denied", allowed=False))
    shop = Shop()

    result = shop.agent(gate(approvals), ("send_invoice", ANA)).run_sync("invoice ana")

    assert shop.sent == []
    assert "did not approve" in result.output
    assert "denied" in result.output


def test_an_expired_request_never_runs_the_tool() -> None:
    approvals = FakeApprovals(answer(status="expired", allowed=False))
    shop = Shop()

    shop.agent(gate(approvals), ("send_invoice", ANA)).run_sync("invoice ana")

    assert shop.sent == []


def test_an_approval_without_allowed_true_never_runs_the_tool() -> None:
    approvals = FakeApprovals(answer(status="approved", allowed=False, paused=True))
    shop = Shop()

    shop.agent(gate(approvals), ("send_invoice", ANA)).run_sync("invoice ana")

    assert shop.sent == []


def test_an_approval_of_a_changed_version_does_not_run_and_is_recorded_as_not_done() -> None:
    approvals = FakeApprovals(answer(changed=True, approved_summary="Invoice bob only"))
    shop = Shop()

    result = shop.agent(gate(approvals), ("send_invoice", ANA)).run_sync("invoice ana")

    assert shop.sent == []
    assert "Invoice bob only" in result.output
    assert approvals.outcomes[0][1] == "failed"


def test_an_api_that_cannot_be_reached_keeps_the_tool_from_running() -> None:
    approvals = FakeApprovals(fail=True)
    shop = Shop()

    result = shop.agent(gate(approvals), ("send_invoice", ANA)).run_sync("invoice ana")

    assert shop.sent == []
    assert "could not be asked" in result.output


async def test_an_async_run_waits_for_the_same_approval() -> None:
    shop = Shop()
    agent = shop.agent(gate(FakeApprovals(answer())), ("send_invoice", ANA))

    await agent.run("invoice ana")

    assert shop.sent == ["ana@example.com"]


async def test_an_async_denial_never_runs_the_tool() -> None:
    shop = Shop()
    approvals = FakeApprovals(answer(status="denied", allowed=False))

    await shop.agent(gate(approvals), ("send_invoice", ANA)).run("invoice ana")

    assert shop.sent == []
