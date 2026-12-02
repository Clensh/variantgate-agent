import re
from typing import Optional

from variantgate import MAX_SOURCES, Source, Sources
from variantgate.source_limits import MAX_EXCERPT_BYTES, clip_bytes, utf8_length

INVOICE = "Our bank changed: DE89 3704 0044 0532 0130 00"
CJK = "漢" * 2000
"""2000 characters taking 3 bytes each."""
EMOJI = "\U0001f600"
SURROGATE = re.compile("[\ud800-\udfff]")


def tools(
    read: Sources, count: int, text: Optional[str] = None, *, trusted: bool = True
) -> Sources:
    for index in range(1, count + 1):
        read.tool(f"lookup {index}", text, trusted=trusted)
    return read


def excerpt_bytes(listed: list[Source]) -> int:
    return sum(utf8_length(source.get("excerpt", "")) for source in listed)


def test_at_most_the_apis_limit_is_listed() -> None:
    assert len(tools(Sources(), 15).list()) == MAX_SOURCES


def test_the_newest_are_kept_and_the_oldest_folded_when_none_has_text() -> None:
    listed = tools(Sources(), 12).list()

    assert (listed[0]["kind"], listed[0]["label"]) == ("other", "3 more inputs")
    assert listed[-1]["label"] == "lookup 12"


def test_folded_inputs_without_text_are_named_by_their_labels() -> None:
    first = tools(Sources(), 11).list()[0]

    assert first.get("excerpt") == "lookup 1\nlookup 2"


def test_untrusted_text_read_first_is_kept_however_much_follows() -> None:
    read = tools(Sources().email("Email from billing", INVOICE), 10)

    assert any(source.get("excerpt") == INVOICE for source in read.list())


def test_the_persons_instruction_is_kept_over_inputs_without_text() -> None:
    read = tools(Sources().user("Pay Acme"), 10, trusted=False)

    assert any(source["kind"] == "user" for source in read.list())


def test_untrusted_text_is_kept_before_the_persons_instruction() -> None:
    read = tools(Sources().user("Pay Acme"), 10, "page", trusted=False)

    assert all(source["kind"] != "user" for source in read.list())


def test_folded_texts_join_untrusted_first_each_after_its_label() -> None:
    read = tools(Sources().user("Pay Acme"), 10, "page", trusted=False)

    first = read.list()[0]

    assert first.get("excerpt") == "lookup 1: page\nThe person's instruction: Pay Acme"


def test_kept_inputs_are_listed_in_the_order_they_were_read() -> None:
    read = tools(tools(Sources().email("Email", INVOICE), 5).user("Pay"), 5)

    labels = [source["label"] for source in read.list()]

    assert labels[1:4] == ["Email", "lookup 4", "lookup 5"]
    assert labels[-1] == "lookup 5"


def test_the_folded_entry_is_trusted_when_every_folded_input_was() -> None:
    first = tools(Sources(), 11).list()[0]

    assert first.get("trust") == "trusted"


def test_the_folded_entry_is_untrusted_when_any_folded_input_was() -> None:
    read = Sources().email("Email")
    for _ in range(MAX_SOURCES):
        read.user("more")

    first = read.list()[0]

    assert first.get("trust") == "untrusted"


def test_all_excerpts_together_stay_within_the_byte_limit() -> None:
    listed = tools(Sources(), 10, CJK, trusted=False).list()

    assert excerpt_bytes(listed) <= MAX_EXCERPT_BYTES


def test_trusted_excerpts_are_shortened_before_untrusted_ones() -> None:
    read = tools(tools(Sources(), 5, CJK), 5, CJK, trusted=False)

    untrusted = [s for s in read.list() if s.get("trust") == "untrusted"]

    assert [source.get("excerpt") for source in untrusted] == [CJK] * 5


def test_an_excerpt_with_no_room_left_is_dropped() -> None:
    read = tools(tools(Sources(), 5, CJK), 5, CJK, trusted=False)

    assert "excerpt" not in read.list()[0]


def test_then_the_oldest_untrusted_excerpts_are_shortened_first() -> None:
    listed = tools(Sources(), 10, CJK, trusted=False).list()

    assert len(listed[0].get("excerpt", "")) < len(CJK)
    assert listed[-1].get("excerpt") == CJK


def test_shortening_never_splits_a_character() -> None:
    listed = tools(Sources(), 10, EMOJI * 1500, trusted=False).list()

    excerpts = [source.get("excerpt", "") for source in listed]

    assert not any(SURROGATE.search(text) for text in excerpts)
    assert any(text.endswith(EMOJI + "…") for text in excerpts)


def test_the_cut_mark_counts_when_cutting_to_a_byte_limit() -> None:
    assert clip_bytes("abcdef", 5) == "ab…"


def test_text_that_fits_the_byte_limit_is_kept_as_it_is() -> None:
    assert clip_bytes("abc", 3) == "abc"


def test_nothing_is_left_when_not_one_character_fits() -> None:
    assert clip_bytes("abcdef", 3) == ""


def test_utf8_bytes_of_every_width_are_counted() -> None:
    assert utf8_length("aé漢" + EMOJI) == 10
