import unittest

import pytest

from support import DROP, KEY, ApiTest, approved, decision
from variantgate import (
    DEFAULT_API_URL,
    ApprovalApiError,
    ApprovalClient,
    ConfigurationError,
    OutOfScopeError,
)

SCOPE_MESSAGE = "this agent key may only ask for: deploy.*, refund.create"
OUT_OF_SCOPE = {"error": {"code": "action_out_of_scope", "message": SCOPE_MESSAGE}}


class Asking(ApiTest):
    def test_ask_sends_the_key_as_a_bearer_token(self) -> None:
        self.api.answer(decision())

        self.client.ask("email.send", "Send the invoice")

        assert self.last_call().headers["authorization"] == f"Bearer {KEY}"

    def test_ask_posts_the_request_with_the_clients_agent_name(self) -> None:
        self.api.answer(decision())

        self.client.ask("email.send", "Send the invoice", wait_seconds=30)

        call = self.last_call()
        assert (call.method, call.path) == ("POST", "/v1/requests")
        assert call.body == {
            "action": "email.send",
            "agent": "bot",
            "summary": "Send the invoice",
            "wait_seconds": 30,
        }

    def test_ask_sends_money_details_and_a_chosen_agent_name(self) -> None:
        self.api.answer(decision())

        self.client.ask(
            "payment.refund",
            "Refund 49.00 EUR",
            agent="refunds",
            amount="49.00",
            currency="EUR",
            details={"order": 1182},
            ttl_seconds=60,
        )

        body = self.last_call().body
        assert body["agent"] == "refunds"
        assert (body["amount"], body["currency"]) == ("49.00", "EUR")
        assert (body["details"], body["ttl_seconds"]) == ({"order": 1182}, 60)

    def test_ask_returns_the_request_as_the_api_answered(self) -> None:
        self.api.answer(approved(id="req-9"))

        answer = self.client.ask("email.send", "Send the invoice")

        assert (answer["id"], answer["allowed"]) == ("req-9", True)


class Following(ApiTest):
    def test_check_asks_the_server_to_hold_the_call_while_pending(self) -> None:
        self.api.answer(decision())

        self.client.check("req-1", 30)

        assert self.last_call().path == "/v1/requests/req-1?wait_seconds=30"

    def test_check_without_waiting_sends_no_query(self) -> None:
        self.api.answer(decision())

        self.client.check("req-1")

        assert self.last_call().path == "/v1/requests/req-1"

    def test_request_ids_are_escaped_in_the_path(self) -> None:
        self.api.answer(decision())

        self.client.withdraw("../workspaces/x")

        assert self.last_call().path == "/v1/requests/..%2Fworkspaces%2Fx/withdraw"

    def test_report_outcome_sends_the_outcome_and_its_note(self) -> None:
        self.api.answer(approved())

        self.client.report_outcome("req-1", "succeeded", "refund re_123")

        call = self.last_call()
        assert call.path == "/v1/requests/req-1/outcome"
        assert call.body == {"note": "refund re_123", "outcome": "succeeded"}

    def test_a_long_outcome_note_is_cut_to_the_apis_limit(self) -> None:
        self.api.answer(approved())

        self.client.report_outcome("req-1", "succeeded", "x" * 5000)

        assert len(self.last_call().body["note"]) == 2000


class Failing(ApiTest):
    def test_a_refusal_raises_with_the_apis_code_and_status(self) -> None:
        self.api.answer({"error": {"code": "rate_limited", "message": "Slow down."}}, status=429)

        with pytest.raises(ApprovalApiError) as raised:
            self.client.check("req-1")

        assert (raised.value.code, raised.value.status) == ("rate_limited", 429)
        assert str(raised.value) == "Slow down."

    def test_a_refusal_without_an_error_body_still_raises(self) -> None:
        self.api.answer(b"<html>bad gateway</html>", status=502)

        with pytest.raises(ApprovalApiError) as raised:
            self.client.check("req-1")

        assert raised.value.code == "unknown"
        assert str(raised.value) == "the API answered 502"

    def test_a_refusal_with_a_malformed_error_still_raises(self) -> None:
        self.api.answer({"error": "nope"}, status=400)

        with pytest.raises(ApprovalApiError) as raised:
            self.client.check("req-1")

        assert (raised.value.code, raised.value.status) == ("unknown", 400)

    def test_a_dropped_connection_is_a_network_error(self) -> None:
        self.api.answer(DROP)

        with pytest.raises(ApprovalApiError) as raised:
            self.client.check("req-1")

        assert (raised.value.code, raised.value.status) == ("network", 0)

    def test_an_api_nobody_listens_on_is_a_network_error(self) -> None:
        self.api.close()

        with pytest.raises(ApprovalApiError) as raised:
            self.client.check("req-1")

        assert raised.value.code == "network"

    def test_a_success_that_is_not_a_request_is_refused(self) -> None:
        self.api.answer({"allowed": True})

        with pytest.raises(ApprovalApiError) as raised:
            self.client.check("req-1")

        assert raised.value.code == "invalid_response"


class OutOfScope(ApiTest):
    def test_an_out_of_scope_refusal_is_an_out_of_scope_error_with_the_message(self) -> None:
        self.api.answer(OUT_OF_SCOPE, status=403)

        with pytest.raises(OutOfScopeError) as raised:
            self.client.ask("email.send", "Send the invoice")

        assert str(raised.value) == SCOPE_MESSAGE

    def test_an_out_of_scope_error_is_still_an_approval_api_error(self) -> None:
        self.api.answer(OUT_OF_SCOPE, status=403)

        with pytest.raises(ApprovalApiError) as raised:
            self.client.ask("email.send", "Send the invoice")

        assert (raised.value.code, raised.value.status) == ("action_out_of_scope", 403)

    def test_another_forbidden_refusal_is_not_an_out_of_scope_error(self) -> None:
        self.api.answer({"error": {"code": "forbidden", "message": "No."}}, status=403)

        with pytest.raises(ApprovalApiError) as raised:
            self.client.ask("email.send", "Send the invoice")

        assert not isinstance(raised.value, OutOfScopeError)


class Configuring(unittest.TestCase):
    def test_a_client_without_a_key_cannot_be_made(self) -> None:
        with pytest.raises(ConfigurationError):
            ApprovalClient(environ={})

    def test_the_address_key_and_name_come_from_the_environment(self) -> None:
        env = {
            "VARIANTGATE_API_URL": "https://api.example.com/",
            "VARIANTGATE_KEY": "gl_env",
            "VARIANTGATE_AGENT": "nightly",
        }

        client = ApprovalClient(environ=env)

        assert (client.api_url, client.agent) == ("https://api.example.com", "nightly")

    def test_the_hosted_service_is_the_default_address(self) -> None:
        client = ApprovalClient(environ={"VARIANTGATE_KEY": "gl_env"})

        assert (client.api_url, client.agent) == (DEFAULT_API_URL, "agent")

    def test_the_key_never_appears_in_the_clients_text(self) -> None:
        client = ApprovalClient(key="gl_secret", environ={})

        assert "gl_secret" not in repr(client)
