"""The shelf's measure: what counts as an entry, as an answer and as harm. Nothing here asks a model or opens a page."""

import json

import pytest

from loops.measures import shelf, shelf_look, shelf_marks
from loops.verdict import compare

GOOD = {"true": True, "backed": True, "asked": True, "double": None, "why": ""}


def _entry(name: str, text: str, **more) -> dict:
    note = name.partition(":")[2].partition("#")[0]
    return {"id": name, "kind": name.partition(":")[0], "note": note, "folder": note.split("/")[0], "source": "notes",
            "title": name, "level": "beginner", "text": text, "stems": text.split(), "faults": [], "facts": [],
            "boards": [], **more}  # fmt: skip


def _side(entries: list[dict], found: dict[str, list[str]], said: dict[tuple[str, str], str], wants=None):
    """A shelf where the search finds `found` for each question, and an entry is worth `said` for one, or beside it."""
    asked = [{"id": i, "q": f"question {i}", "part": shelf.OPEN, "topic": "rules", "views": 1} for i in found]
    seen = {"entries": [dict(e) for e in entries], "questions": {i: {"found": ids} for i, ids in found.items()}}
    for i, ids in (wants or {}).items():
        seen["questions"][i] = {"q": f"question {i}", "before": "", "wants": ids, "found": found[i]}
        asked = [q for q in asked if q["id"] != i]
    side = shelf.Shelf(seen, asked)
    for i, q in side.asked.items():
        for e in side.entries.values():
            side.marked[shelf_marks.for_question(q, e)] = said.get((i, e["id"]), shelf_marks.BESIDE)
    side.marked |= {e["key"]: GOOD for e in side.entries.values()}
    return side


FORK = _entry("note:tactics/fork", "one piece attacks two things")
PIN = _entry("note:tactics/pin", "a piece that can not move")
NEW = _entry("answer:rules/check#0", "nobody has to say check")


def test_the_questions_can_be_read_and_the_parts_do_not_overlap():
    rows = shelf.questions()
    parts = {part: [q for q in rows if q["part"] == part] for part in (shelf.OPEN, shelf.HELD)}
    assert len(parts[shelf.OPEN]) > 400 and len(parts[shelf.HELD]) > 200
    assert len({q["id"] for q in rows}) == len({q["q"].lower() for q in rows}) == len(rows)
    assert all(q["q"].strip() and q["topic"] and (q.get("views") or q.get("puzzles")) for q in rows)


def test_the_held_out_questions_are_not_in_the_repository_in_words():
    text = shelf.HELD_OUT.read_text(encoding="ascii")
    assert not any(q["q"] in text or q["id"] in text for q in shelf.questions() if q["part"] == shelf.HELD)
    assert {q["part"] for q in shelf.questions(held_out=False)} == {shelf.OPEN}


def test_a_question_is_answered_by_what_stands_among_the_first():
    ids = [f"note:x/{n}#0" for n in range(6)]
    entries = [_entry(i.removesuffix("#0"), i) for i in ids]
    side = _side(entries, {"q": ids}, {("q", "note:x/5"): "answers"})
    assert not side.answered("q")  # it is the sixth
    side = _side(entries, {"q": ids[::-1]}, {("q", "note:x/5"): "answers"})
    assert side.answered("q")


def test_a_known_passage_answers_without_being_marked():
    side = _side([FORK, PIN], {"f": ["note:tactics/pin#0"]}, {}, wants={"f": ["note:tactics/pin#0"]})
    side.marked.clear()
    assert side.answered("f") and side.unmarked({})[0] == []


def test_the_new_entry_that_answers_is_a_gain_and_no_harm():
    was = _side([FORK, PIN], {"q": ["note:tactics/fork#0"]}, {})
    now = _side([FORK, PIN, NEW], {"q": [NEW["id"], "note:tactics/fork#0"]}, {("q", NEW["id"]): "answers"})
    assert shelf.harmed(was, now) == {}
    found = shelf.numbers(was, now)
    assert found["questions answered, open"]["a"] == [0.0] and found["questions answered, open"]["b"] == [1.0]
    assert compare(found["entries that count"])["gain"] == 1


@pytest.mark.parametrize(("worth", "harm"), [("trap", 1), ("beside", 0), ("helps", 0), ("answers", 0)])
def test_a_new_entry_harms_where_it_stands_beside_the_answer_and_only_looks_like_one(worth, harm):
    said = {("q", "note:tactics/fork"): "answers", ("q", NEW["id"]): worth}
    was = _side([FORK], {"q": ["note:tactics/fork#0"]}, said)
    now = _side([FORK, NEW], {"q": [NEW["id"], "note:tactics/fork#0"]}, said)
    assert len(shelf.harmed(was, now)) == harm


def test_where_nothing_was_right_before_there_is_no_harm_but_it_is_worth_less_and_told():
    was = _side([FORK], {"q": ["note:tactics/fork#0"]}, {})
    now = _side([FORK, NEW], {"q": [NEW["id"], "note:tactics/fork#0"]}, {("q", NEW["id"]): "trap"})
    assert shelf.harmed(was, now) == {} and list(shelf.misled(was, now)) == ["q"]
    assert was.worth("q") == 0 and now.worth("q") == -shelf.TRAP_COSTS
    assert "looks like the answer and is not" in shelf.told(was, now)


def test_a_new_trap_in_the_place_of_an_old_one_harms_nobody():
    said = {("q", "note:tactics/fork"): "answers", ("q", "note:tactics/pin"): "trap", ("q", NEW["id"]): "trap"}
    was = _side([FORK, PIN], {"q": ["note:tactics/fork#0", "note:tactics/pin#0"]}, said)
    now = _side([FORK, PIN, NEW], {"q": ["note:tactics/fork#0", NEW["id"]]}, said)
    assert shelf.harmed(was, now) == shelf.misled(was, now) == {}


def test_an_answer_that_is_pushed_out_is_harm_whatever_took_its_place():
    said = {("q", "note:tactics/fork"): "answers"}
    was = _side([FORK, PIN], {"q": ["note:tactics/fork#0"]}, said)
    now = _side([FORK, PIN], {"q": ["note:tactics/pin#0"]}, said)
    assert list(shelf.harmed(was, now)) == ["q"]
    assert compare(shelf.numbers(was, now)["questions answered, open"])["gain"] == -1


def test_a_trap_that_goes_away_is_a_gain():
    said = {("q", "note:tactics/pin"): "trap"}
    was = _side([FORK, PIN], {"q": ["note:tactics/pin#0"]}, said)
    now = _side([FORK], {"q": ["note:tactics/fork#0"]}, said)
    assert compare(shelf.numbers(was, now)["answers, less a tenth for each trap"])["gain"] == shelf.TRAP_COSTS


def test_the_same_shelf_twice_moves_nothing():
    side = _side([FORK, PIN], {"q": ["note:tactics/fork#0"]}, {("q", "note:tactics/fork"): "answers"})
    assert {compare(n)["said"] for n in shelf.numbers(side, side).values()} == {"same"}


def test_the_newer_of_two_that_say_the_same_is_the_double():
    text = "one piece attacks two things at once and only one can be saved"
    old, new = _entry("note:tactics/fork", text), _entry("note:tactics/a-fork", f"{text} now")
    assert shelf.doubles([dict(e, stems=frozenset(e["stems"])) for e in (new, old)], ["note:tactics/fork"]) == {
        "note:tactics/a-fork": "note:tactics/fork"
    }


def test_a_note_and_the_questions_under_it_may_say_the_same():
    text = frozenset(["one", "piece", "attacks", "two", "things"])
    note, asked = _entry("note:tactics/fork", ""), _entry("answer:tactics/fork#0", "")
    assert shelf.doubles([note | {"stems": text}, asked | {"stems": text}], []) == {}


def test_a_question_that_is_there_already_is_a_double():
    one, two = (_entry(f"answer:{n}#0", n, title="What is a fork?", stems=frozenset([n])) for n in ("a/a", "b/b"))
    assert shelf.doubles([one, two], []) == {"answer:b/b#0": "answer:a/a#0"}


@pytest.mark.parametrize(
    ("change", "words"),
    [
        ({}, []),
        ({"true": False, "why": "the king may not"}, ["not true: the king may not"]),
        ({"backed": False}, ["nothing proves it"]),
        ({"asked": False}, ["nobody asks this"]),
        ({"double": "rules/draws"}, ["says the same as rules/draws"]),
    ],
)
def test_an_entry_counts_only_when_nothing_speaks_against_it(change, words):
    assert shelf.why_not(NEW, {}, GOOD | change) == words


def test_what_code_found_wrong_counts_whatever_claude_says():
    assert shelf.why_not(NEW | {"faults": ["not mate"]}, {}, GOOD) == ["not mate"]


# ---------- the marks ----------


def test_a_mark_holds_for_these_words_only():
    question = {"q": "what is a fork"}
    keys = {shelf_marks.for_question(question, e) for e in (FORK, FORK | {"text": "changed"}, FORK | {"title": "T"})}
    assert len(keys) == 3 and shelf_marks.for_question({"q": "and a pin"}, FORK) not in keys
    assert shelf_marks.for_question(question, FORK | {"level": "club"}) in keys
    assert shelf_marks.for_entry(NEW) != shelf_marks.for_entry(NEW | {"facts": [{"fact": "x"}]})


def test_claude_is_given_names_that_lead_back_to_the_keys():
    text, names = shelf_marks.search_talk([
        {"q": "first", "passages": [FORK | {"key": "k1"}, PIN | {"key": "k2"}]},
        {"q": "and then", "before": "first", "passages": [NEW | {"key": "k3"}]},
    ])  # fmt: skip
    assert names == {"1a": "k1", "1b": "k2", "2a": "k3"}
    assert "Before it they asked: first" in text and "notes" not in text


def test_a_reply_that_is_no_mark_is_not_taken_for_one():
    assert shelf_marks.right_search("trap") and not shelf_marks.right_search("maybe")
    assert shelf_marks.right_shelf(GOOD) and not shelf_marks.right_shelf(GOOD | {"true": "yes"})
    assert not shelf_marks.right_shelf("yes")


def test_the_first_mark_of_two_holds(tmp_path):
    file = tmp_path / "marks.jsonl"
    assert shelf_marks.read(file) == {}
    file.write_text("".join(json.dumps({"key": "k", "mark": m}) + "\n" for m in ("trap", "helps")), encoding="utf-8")
    assert shelf_marks.read(file) == {"k": "trap"}


# ---------- what code proves ----------


def test_words_taken_over_from_a_page_are_noticed():
    page = "If the board falls over, the player whose turn it is may ask the arbiter to put the clock right again."
    assert shelf_look.shared("When pieces fall, stop the clock and put them back together.", page) is None
    assert shelf_look.shared(f"Note this. {page}", page).startswith("if the board falls over")


def test_a_proof_is_asked_for_once_and_kept_with_what_it_said():
    proofs, asked = shelf_look.Proofs({"known": ""}), []
    assert proofs.of("known", lambda: asked.append(1)) == ""
    assert proofs.of("new", lambda: "not mate") == proofs.of("new", lambda: asked.append(1)) == "not mate"
    assert asked == [] and proofs.new == {"new": "not mate"}
