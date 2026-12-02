from typing import Any

import pytest

from support import ApiTest, decision
from variantgate import ApprovalApiError, SqlPreview, preview_problem

EMAIL: dict[str, Any] = {
    "kind": "email",
    "to": ["ana@example.com"],
    "subject": "Invoice 1042",
    "body": "Your invoice is attached.",
}
RECORDS: dict[str, Any] = {
    "kind": "records",
    "columns": ["id", "email"],
    "rows": [["c_1", "ana@example.com"]],
    "total": 1,
}
SQL: SqlPreview = {"kind": "sql", "statement": "DELETE FROM users WHERE id = 7", "rows_affected": 1}


def test_each_kind_with_its_required_fields_fits() -> None:
    fitting = [
        EMAIL,
        {"kind": "diff", "patch": "--- a/x\n+++ b/x\n"},
        {**SQL, "plan": "Index Scan"},
        RECORDS,
        {"kind": "text", "title": "#ops", "body": "Deploy is done."},
        {**EMAIL, "subject": ""},
    ]

    assert [preview_problem(preview) for preview in fitting] == [None] * len(fitting)


def test_an_email_needs_someone_to_send_to() -> None:
    assert "`preview.to`" in (preview_problem({**EMAIL, "to": []}) or "")


def test_more_than_fifty_copies_are_refused() -> None:
    bcc = [f"p{at}@example.com" for at in range(51)]

    assert "at most 50" in (preview_problem({**EMAIL, "bcc": bcc}) or "")


def test_blank_overlong_or_missing_text_is_refused() -> None:
    assert "must not be empty" in (preview_problem({**EMAIL, "cc": [" "]}) or "")
    assert "320" in (preview_problem({**EMAIL, "to": ["x" * 321]}) or "")
    assert "must be text" in (preview_problem({**EMAIL, "subject": 5}) or "")
    assert "is required" in (preview_problem({"kind": "diff"}) or "")


def test_a_row_count_must_be_a_whole_number() -> None:
    assert "whole number" in (preview_problem({**SQL, "rows_affected": -1}) or "")
    assert "whole number" in (preview_problem({**SQL, "rows_affected": True}) or "")


def test_a_text_preview_needs_a_body_and_a_kind_must_be_known() -> None:
    assert "`preview.body`" in (preview_problem({"kind": "text", "body": ""}) or "")
    assert "`preview.kind`" in (preview_problem({"kind": "video"}) or "")


def test_records_need_one_to_twenty_columns_and_at_most_fifty_rows() -> None:
    rows = [["c", "e"]] * 51

    assert "1 to 20" in (preview_problem({**RECORDS, "columns": []}) or "")
    assert "at most 50" in (preview_problem({**RECORDS, "rows": rows, "total": 51}) or "")


def test_a_row_with_the_wrong_cells_is_refused() -> None:
    assert "one cell" in (preview_problem({**RECORDS, "rows": [["c"]]}) or "")
    assert "cells must" in (preview_problem({**RECORDS, "rows": [["c", {}]]}) or "")
    assert "500" in (preview_problem({**RECORDS, "rows": [["c", "x" * 501]]}) or "")


def test_a_total_below_the_rows_shown_is_refused() -> None:
    assert "`preview.total`" in (preview_problem({**RECORDS, "total": 0}) or "")


def test_null_numbers_and_booleans_are_cells_and_total_may_be_left_out() -> None:
    records = {"kind": "records", "columns": ["a", "b"], "rows": [[None, 3], [True, 1.5]]}

    assert preview_problem(records) is None


class AskingWithAPreview(ApiTest):
    def test_ask_leaves_the_preview_out_when_there_is_none(self) -> None:
        self.api.answer(decision())

        self.client.ask("email.send", "Send it")

        assert "preview" not in self.last_call().body

    def test_the_preview_is_sent_as_given(self) -> None:
        self.api.answer(decision())

        self.client.ask("database.delete", "Delete user 7", preview=SQL)

        assert self.last_call().body["preview"] == SQL

    def test_a_preview_over_the_limits_is_refused_before_sending(self) -> None:
        with pytest.raises(ApprovalApiError) as raised:
            self.client.ask("code.push", "Push", preview={"kind": "diff", "patch": ""})

        assert raised.value.code == "invalid_request"
        assert self.api.calls == []
