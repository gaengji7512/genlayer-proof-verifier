"""Reproducible proof that every verdict belongs to exactly one request.

The review asked for evidence that a result shown to a caller is tied to that
caller's submission — not to a global "latest" value — and that concurrent
submissions (identical URL + condition included) and content changes between
overlapping requests cannot hide or misattribute one another's result.

These tests execute the real `contract.py` in the GenLayer direct VM. Each
scenario reproduces one of the review's cases:

* ``test_identical_url_and_condition_*`` — same (url, keyword), distinct ids.
* ``test_content_change_between_requests`` — same URL, different page content.
* ``test_duplicate_request_id_*``       — reuse of an id cannot overwrite.
* ``test_showing_one_request_never_*``  — reading one record leaves others intact.

Run: ``python3 -m pytest tests -v``
"""

from pathlib import Path

import pytest

CONTRACT = str(Path(__file__).resolve().parent.parent / "contract.py")

PAGE_WITH_KEYWORD = """
GenLayer Quest Hub
Home | Quests | Leaderboard
GENLAYER BRADBURY QUEST — AIRDROP REWARD
Complete the writing quest and claim your AIRDROP reward before 31 December.
Rewards are distributed to eligible wallets after review.
"""

PAGE_WITHOUT_KEYWORD = """
Gen Community Blog
Home | Archive | About
Our weekly digest covers validator statistics and node operations.
No promotions are running this week.
"""

URL = "https://example.com/quest"


# --------------------------------------------------------------------------- #
# helpers
# --------------------------------------------------------------------------- #
def _mock_page(direct_vm, body: str, *, answer: bool, reason: str) -> None:
    """Point the mocked web + LLM at one snapshot of the page."""
    direct_vm.clear_mocks()
    direct_vm.mock_web(
        r"example\.com/quest", {"method": "GET", "status": 200, "body": body}
    )
    direct_vm.mock_llm(
        r"(?i)airdrop",
        '{"matches": %s, "reason": "%s"}'
        % ("true" if answer else "false", reason),
    )


def _record(contract, request_id: str) -> dict:
    """Read one request's record exactly the way the frontend does."""
    import json

    raw = contract.get_request_result(request_id)
    assert isinstance(raw, str)
    assert raw != "", f"no record stored for request_id={request_id}"
    return json.loads(raw)


# --------------------------------------------------------------------------- #
# a) identical URL + condition, distinct request ids
# --------------------------------------------------------------------------- #
def test_identical_url_and_condition_requests_keep_separate_records(direct_vm, direct_deploy):
    contract = direct_deploy(CONTRACT)
    _mock_page(direct_vm, PAGE_WITH_KEYWORD, answer=True, reason="Page announces an AirDrop.")

    request_a = "9f0f1c0e-6a1a-4c6e-9d35-0f0b1a2c3d4e"
    request_b = "1b2c3d4e-5f60-4718-9a0b-1c2d3e4f5a6b"

    assert contract.verify_url_keyword(URL, "AIRDROP", request_a) is True
    record_a_before = contract.get_request_result(request_a)

    # The second submission is byte-for-byte identical in (url, keyword) but
    # carries its own request id.
    assert contract.verify_url_keyword(URL, "AIRDROP", request_b) is True

    record_a = _record(contract, request_a)
    record_b = _record(contract, request_b)

    assert record_a["request_id"] == request_a
    assert record_b["request_id"] == request_b
    assert record_a["matches"] is True and record_b["matches"] is True
    # Distinct records, distinct ordering stamps — neither replaced the other.
    assert record_a["seq"] != record_b["seq"]
    assert contract.get_request_result(request_a) == record_a_before

    stats = contract.get_stats()
    assert stats == {"verified_count": 2, "matched_count": 2}


def test_many_identical_requests_all_remain_readable(direct_vm, direct_deploy):
    contract = direct_deploy(CONTRACT)
    _mock_page(direct_vm, PAGE_WITH_KEYWORD, answer=True, reason="AirDrop present.")

    ids = [f"req-{index:03d}" for index in range(1, 6)]
    for request_id in ids:
        assert contract.verify_url_keyword(URL, "AIRDROP", request_id) is True

    records = [_record(contract, request_id) for request_id in ids]
    assert [record["request_id"] for record in records] == ids
    assert [record["seq"] for record in records] == [1, 2, 3, 4, 5]
    assert all(record["matches"] is True for record in records)
    assert contract.get_stats()["verified_count"] == 5


# --------------------------------------------------------------------------- #
# b) the page changes between overlapping requests
# --------------------------------------------------------------------------- #
def test_content_change_between_requests_keeps_each_verdict(direct_vm, direct_deploy):
    """Request A judged v1 (keyword present); request B judged v2 (absent)."""
    contract = direct_deploy(CONTRACT)
    request_a = "aaa-before-change"
    request_b = "bbb-after-change"

    _mock_page(direct_vm, PAGE_WITH_KEYWORD, answer=True, reason="Page announces an AirDrop.")
    assert contract.verify_url_keyword(URL, "AIRDROP", request_a) is True
    record_a_before = contract.get_request_result(request_a)

    # The page is edited before B is executed. A's verdict must survive.
    _mock_page(direct_vm, PAGE_WITHOUT_KEYWORD, answer=False, reason="No AirDrop on this page.")
    assert contract.verify_url_keyword(URL, "AIRDROP", request_b) is False

    record_a = _record(contract, request_a)
    record_b = _record(contract, request_b)

    assert record_a["matches"] is True
    assert record_b["matches"] is False
    # Same URL and same condition, different page snapshot, different verdicts.
    assert record_a["url"] == record_b["url"] == URL
    assert record_a["target_keyword"] == record_b["target_keyword"] == "AIRDROP"
    assert record_a["content_fingerprint"] != record_b["content_fingerprint"]
    # Reading B never rewrote or hid A.
    assert contract.get_request_result(request_a) == record_a_before
    assert contract.get_stats() == {"verified_count": 2, "matched_count": 1}


def test_content_change_in_reverse_order_keeps_each_verdict(direct_vm, direct_deploy):
    """Order independence: false-then-true gives the same per-request mapping."""
    contract = direct_deploy(CONTRACT)


    _mock_page(direct_vm, PAGE_WITHOUT_KEYWORD, answer=False, reason="Nothing on this page.")
    assert contract.verify_url_keyword(URL, "AIRDROP", "first") is False

    _mock_page(direct_vm, PAGE_WITH_KEYWORD, answer=True, reason="AirDrop found.")
    assert contract.verify_url_keyword(URL, "AIRDROP", "second") is True

    assert _record(contract, "first")["matches"] is False
    assert _record(contract, "second")["matches"] is True
    assert contract.get_stats() == {"verified_count": 2, "matched_count": 1}


def test_same_page_different_conditions_do_not_overwrite(direct_vm, direct_deploy):
    contract = direct_deploy(CONTRACT)
    direct_vm.clear_mocks()
    direct_vm.mock_web(
        r"example\.com/quest", {"method": "GET", "status": 200, "body": PAGE_WITH_KEYWORD}
    )
    # Match the condition line, not the page text (the page mentions AIRDROP).
    direct_vm.mock_llm(
        r"condition \(keyword or short prompt\): AIRDROP reward",
        '{"matches": true, "reason": "Announces an AirDrop."}',
    )
    direct_vm.mock_llm(
        r"condition \(keyword or short prompt\): validator statistics",
        '{"matches": false, "reason": "No validator statistics."}',
    )

    assert contract.verify_url_keyword(URL, "AIRDROP reward", "cond-a") is True
    assert contract.verify_url_keyword(URL, "validator statistics", "cond-b") is False

    assert _record(contract, "cond-a")["matches"] is True
    assert _record(contract, "cond-a")["target_keyword"] == "AIRDROP reward"
    assert _record(contract, "cond-b")["matches"] is False
    assert _record(contract, "cond-b")["target_keyword"] == "validator statistics"


# --------------------------------------------------------------------------- #
# c) a reused request id cannot replace an earlier result
# --------------------------------------------------------------------------- #
def test_duplicate_request_id_reverts_and_preserves_original(direct_vm, direct_deploy):
    contract = direct_deploy(CONTRACT)
    _mock_page(direct_vm, PAGE_WITH_KEYWORD, answer=True, reason="Page announces an AirDrop.")
    assert contract.verify_url_keyword(URL, "AIRDROP", "reused-id") is True
    original = contract.get_request_result("reused-id")

    # Same id, different (url, keyword) and a different verdict attempt.
    _mock_page(direct_vm, PAGE_WITHOUT_KEYWORD, answer=False, reason="No AirDrop.")
    with direct_vm.expect_revert("already recorded"):
        contract.verify_url_keyword(URL, "AIRDROP", "reused-id")

    assert contract.get_request_result("reused-id") == original
    assert contract.get_stats() == {"verified_count": 1, "matched_count": 1}


def test_unknown_or_empty_request_id_returns_empty_string(direct_vm, direct_deploy):
    contract = direct_deploy(CONTRACT)
    assert contract.get_request_result("never-submitted") == ""
    assert contract.get_request_result("") == ""
    assert contract.get_stats() == {"verified_count": 0, "matched_count": 0}


def test_stats_have_no_global_latest_result_field(direct_vm, direct_deploy):
    """A display cannot fall back to a global 'latest result' — it does not exist."""
    contract = direct_deploy(CONTRACT)
    _mock_page(direct_vm, PAGE_WITH_KEYWORD, answer=True, reason="AirDrop found.")
    contract.verify_url_keyword(URL, "AIRDROP", "only-request")

    stats = contract.get_stats()
    assert set(stats.keys()) == {"verified_count", "matched_count"}
    # The verdict is reachable only through its request id.
    assert _record(contract, "only-request")["matches"] is True


# --------------------------------------------------------------------------- #
# input validation still reverts without touching state
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize(
    "url, keyword, request_id, message",
    [
        ("", "AIRDROP", "rid-1", "url must not be empty"),
        ("ftp://example.com/x", "AIRDROP", "rid-1", "http://"),
        ("example.com/x", "AIRDROP", "rid-1", "http://"),
        ("https://localhost/x", "AIRDROP", "rid-1", "public"),
        ("https://127.0.0.1/x", "AIRDROP", "rid-1", "public"),
        ("https://example.com/quest", "", "rid-1", "target_keyword must not be empty"),
        ("https://example.com/quest", "AIRDROP", "", "request_id"),
        ("https://example.com/quest", "AIRDROP", "has spaces", "request_id"),
        ("https://example.com/quest", "AIRDROP", "x" * 129, "request_id"),
    ],
)
def test_input_validation_reverts(direct_vm, direct_deploy, url, keyword, request_id, message):
    contract = direct_deploy(CONTRACT)
    with direct_vm.expect_revert(message):
        contract.verify_url_keyword(url, keyword, request_id)
    assert contract.get_stats() == {"verified_count": 0, "matched_count": 0}
    assert contract.get_request_result("rid-1") == ""


def test_unreachable_page_reverts_without_record(direct_vm, direct_deploy):
    contract = direct_deploy(CONTRACT)
    direct_vm.clear_mocks()
    with direct_vm.expect_revert():
        contract.verify_url_keyword("https://example.com/unmocked", "AIRDROP", "rid-x")
    assert contract.get_request_result("rid-x") == ""
    assert contract.get_stats() == {"verified_count": 0, "matched_count": 0}


def test_empty_page_reverts_without_record(direct_vm, direct_deploy):
    contract = direct_deploy(CONTRACT)
    direct_vm.clear_mocks()
    direct_vm.mock_web(
        r"example\.com/blank", {"method": "GET", "status": 200, "body": "   \n  \n"}
    )
    with direct_vm.expect_revert("readable text"):
        contract.verify_url_keyword("https://example.com/blank", "AIRDROP", "rid-blank")
    assert contract.get_request_result("rid-blank") == ""


def test_malformed_llm_answer_reverts_without_record(direct_vm, direct_deploy):
    contract = direct_deploy(CONTRACT)
    direct_vm.clear_mocks()
    direct_vm.mock_web(
        r"example\.com/quest", {"method": "GET", "status": 200, "body": PAGE_WITH_KEYWORD}
    )
    direct_vm.mock_llm(r"(?i)airdrop", '{"matches": "maybe", "reason": "unsure"}')
    with direct_vm.expect_revert():
        contract.verify_url_keyword(URL, "AIRDROP", "rid-bad-llm")
    assert contract.get_request_result("rid-bad-llm") == ""


def test_llm_string_booleans_are_parsed(direct_vm, direct_deploy):
    contract = direct_deploy(CONTRACT)
    direct_vm.clear_mocks()
    direct_vm.mock_web(
        r"example\.com/quest", {"method": "GET", "status": 200, "body": PAGE_WITH_KEYWORD}
    )
    direct_vm.mock_llm(r"(?i)airdrop", '{"matches": "TRUE", "reason": "yes"}')
    assert contract.verify_url_keyword(URL, "AIRDROP", "rid-string-bool") is True
    assert _record(contract, "rid-string-bool")["matches"] is True


def test_validator_compares_only_decision_field(direct_vm, direct_deploy):
    contract = direct_deploy(CONTRACT)
    _mock_page(direct_vm, PAGE_WITH_KEYWORD, answer=True, reason="Page announces an AirDrop.")
    assert contract.verify_url_keyword(URL, "AIRDROP", "rid-validator") is True

    # Same decision, completely different reason/fingerprint -> accepted.
    assert (
        direct_vm.run_validator(
            leader_result={"matches": True, "reason": "different wording", "content_fingerprint": "0" * 16}
        )
        is True
    )
    assert direct_vm.run_validator(leader_result={"matches": False, "reason": "x"}) is False
    assert direct_vm.run_validator(leader_result={"matches": "yes"}) is False
    assert direct_vm.run_validator(leader_result="true") is False
    assert direct_vm.run_validator(leader_error=ValueError("boom")) is False
