"""What proves the notes where a board cannot: `knowledge/facts.jsonl`, in the form of evals/bank/README.md. The pages
themselves are read again by the measure of the loop `shelf` (loops/shelf.md), because a test opens nothing."""

import json

import pytest

from chess_coach import knowledge
from evals.bank import prove

FACTS = [json.loads(line) for line in (knowledge.ROOT / "facts.jsonl").read_text("utf-8").splitlines()]


def test_every_fact_belongs_to_a_note_and_names_what_proves_it():
    assert len({json.dumps(row, sort_keys=True) for row in FACTS}) == len(FACTS)
    for row in FACTS:
        assert set(row) == {"note", "fact", "proof"} and row["fact"].strip(), row
        assert row["note"] in knowledge.notes(), row
        assert row["proof"]["how"] in ("python-chess", "stockfish", "book", "source"), row


def test_a_page_is_named_with_a_link_and_the_words_that_say_so():
    for proof in (row["proof"] for row in FACTS if row["proof"]["how"] == "source"):
        assert set(proof) == {"how", "url", "says"} and proof["url"].startswith("https://"), proof
        assert 3 <= len(proof["says"].split()) <= 60, proof  # long enough to say it, short enough to be a quotation


@pytest.mark.parametrize("row", [r for r in FACTS if r["proof"]["how"] == "python-chess"], ids=lambda r: r["fact"][:60])
def test_the_rules_bear_out_what_they_are_said_to_prove(row):
    assert prove.PROVE["python-chess"](row["proof"]) is None
