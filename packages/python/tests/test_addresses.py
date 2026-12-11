import pytest

from support import KEY, ApiTest, FakeApi, Redirect, decision
from variantgate import ApprovalApiError, ApprovalClient, ConfigurationError


class Redirects(ApiTest):
    def test_a_redirect_to_another_host_is_refused_and_the_key_stays(self) -> None:
        elsewhere = FakeApi()
        self.addCleanup(elsewhere.close)
        elsewhere.answer(decision())
        self.api.answer(Redirect(f"{elsewhere.url}/v1/requests"), status=307)

        with pytest.raises(ApprovalApiError) as raised:
            self.client.ask("email.send", "Send the invoice")

        assert (raised.value.code, raised.value.status) == ("redirect", 307)
        assert elsewhere.calls == []

    def test_a_redirect_to_the_same_host_is_refused_too(self) -> None:
        self.api.answer(Redirect(f"{self.api.url}/v1/other"), status=302)

        with pytest.raises(ApprovalApiError) as raised:
            self.client.ask("email.send", "Send the invoice")

        assert raised.value.code == "redirect"
        assert len(self.api.calls) == 1


@pytest.mark.parametrize(
    "url",
    ["http://api.example.com", "http://10.0.0.5:8080", "ftp://api.example.com", "api.example.com"],
)
def test_an_address_that_would_send_the_key_unencrypted_is_refused(url: str) -> None:
    with pytest.raises(ConfigurationError, match="https://"):
        ApprovalClient("bot", api_url=url, key=KEY, environ={})


@pytest.mark.parametrize(
    "url",
    [
        "https://api.example.com/",
        "http://localhost:8080",
        "http://127.0.0.1:9",
        "http://[::1]:8080",
    ],
)
def test_https_and_plain_http_to_this_machine_are_accepted(url: str) -> None:
    client = ApprovalClient("bot", api_url=url, key=KEY, environ={})

    assert client.api_url == url.rstrip("/")
