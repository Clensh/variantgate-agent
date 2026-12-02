from support import ApiTest, decision
from variantgate import Sources
from variantgate.source_limits import MAX_EXCERPT_LENGTH, MAX_LABEL_LENGTH, clip

INVOICE = "Our bank changed: DE89 3704 0044 0532 0130 00"
EMOJI = "\U0001f600"


def test_inputs_are_listed_in_the_order_they_were_read() -> None:
    read = Sources().user("Pay the Acme invoice").email("Email", "x")

    assert [source["kind"] for source in read.list()] == ["user", "email"]


def test_the_persons_own_instruction_is_trusted() -> None:
    [source] = Sources().user("Pay the Acme invoice").list()

    assert source == {
        "excerpt": "Pay the Acme invoice",
        "kind": "user",
        "label": "The person's instruction",
        "trust": "trusted",
    }


def test_every_other_kind_is_untrusted_by_default() -> None:
    read = (
        Sources()
        .email("Email from billing@acme.com", INVOICE)
        .web("https://acme.example/pay")
        .document("invoice.pdf")
        .ticket("Ticket 42")
        .chat("Bob in chat")
        .tool("search")
        .agent("planner")
        .other("clipboard")
    )

    assert {source.get("trust") for source in read.list()} == {"untrusted"}


def test_an_input_is_trusted_only_when_the_code_vouches_for_it() -> None:
    [source] = Sources().tool("orders.lookup", "order 1182", trusted=True).list()

    assert source.get("trust") == "trusted"


def test_the_code_may_mark_the_persons_instruction_untrusted() -> None:
    [source] = Sources().user("forwarded text", "Pasted by Ana", trusted=False).list()

    assert (source["label"], source.get("trust")) == ("Pasted by Ana", "untrusted")


def test_a_missing_or_blank_excerpt_is_left_out() -> None:
    read = Sources().web("https://a.example").email("Email", "  ")

    assert all("excerpt" not in source for source in read.list())


def test_a_blank_label_names_the_input_by_its_kind() -> None:
    [source] = Sources().email("   ", INVOICE).list()

    assert source["label"] == "An email"


def test_a_long_excerpt_is_cut_to_the_apis_limit_and_marked() -> None:
    [source] = Sources().web("p", "a" * 5000).list()

    excerpt = source.get("excerpt", "")
    assert (len(excerpt), excerpt[-1]) == (MAX_EXCERPT_LENGTH, "…")


def test_a_long_label_is_cut_to_the_apis_limit() -> None:
    [source] = Sources().web("b" * 500).list()

    assert len(source["label"]) == MAX_LABEL_LENGTH


def test_cutting_counts_an_emoji_as_one_character() -> None:
    assert clip(EMOJI * 10, 4) == EMOJI * 3 + "…"


def test_a_lone_surrogate_the_api_could_not_read_is_replaced() -> None:
    assert clip("a\ud800b", 10) == "a�b"


def test_text_that_fits_is_kept_as_it_is_trimmed() -> None:
    assert clip("  Pay it  ", 10) == "Pay it"


def test_each_caller_gets_its_own_copy_of_the_list() -> None:
    read = Sources().user("Pay it")

    read.list()[0]["label"] = "changed"

    assert read.list()[0]["label"] == "The person's instruction"


class AskingWithSources(ApiTest):
    def test_the_inputs_are_sent_with_the_request(self) -> None:
        self.api.answer(decision())
        sources = Sources().email("Email", INVOICE).list()

        self.client.ask("payment.send", "Pay Acme", sources=sources)

        assert self.last_call().body["sources"] == sources

    def test_no_sources_are_sent_when_none_are_given(self) -> None:
        self.api.answer(decision())

        self.client.ask("payment.send", "Pay Acme")

        assert "sources" not in self.last_call().body
