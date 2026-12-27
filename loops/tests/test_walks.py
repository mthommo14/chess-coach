"""What decides whether something is wrong with a page, whether chess is false, and what a round of walks is worth.
Without a browser and without Stockfish."""

import json

import pytest

from loops import book
from loops.measures import walks
from loops.tests.test_bugs import GOOD, LOST, RIGHT, WRONG
from loops.walking import checks, facts, ground, kinds, listed, tour, truth, writing
from loops.walking.checks import Fault
from loops.walking.steps import CannotError, Finding, Step, do, shorten

START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
KINGS = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"


def board(fen=KINGS, drawn=None, **more):
    meant = checks.placement(fen)
    pieces = [
        {"on": s, "at": s, "off": 0, "art": name, "there": True, "seen": True} for s, name in (drawn or meant).items()
    ]
    heard = {f"{f}{r}": meant.get(f"{f}{r}", "empty") for f in "abcdefgh" for r in range(1, 9)}
    return {"fen": fen, "busy": False, "moving": False, "asks": False, "heard": heard, "pieces": pieces,
            "box": {"x": 0, "y": 0, "w": 400, "h": 400}} | more  # fmt: skip


def page(**more):
    return {"boards": [], "sideways": 0, "path": "/games", "controls": [], "cutWords": [], "over": [], "shares": [],
            "words": 200} | more  # fmt: skip


def control(**more):
    return {"role": "button", "name": "Hint", "box": {"x": 0, "y": 0, "w": 80, "h": 40}, "heard": True, "moving": False,
            "off": False, "area": "bar", "left": [80, 40]} | more  # fmt: skip


def kinds_of(faults):
    return [f.kind for f in faults]


# ---------- the board ----------


def test_a_board_that_is_its_position_has_no_fault():
    assert checks.on_the_board(board(), {}) == []
    assert checks.on_the_board(board(START), {}) == []


@pytest.mark.parametrize(
    ("change", "at"),
    [
        (lambda b: b["pieces"].pop(), "drawn"),
        (lambda b: b["pieces"][0].update(at=b["pieces"][1]["at"]), "two on a square"),
        (lambda b: b["pieces"][0].update(there=False), "no picture"),
        (lambda b: b["pieces"][0].update(off=30), "beside its square"),
        (lambda b: b["heard"].update(e2="white rook"), "read out"),
        (lambda b: b.update(fen=KINGS.replace("4k3", "4kk2")), "position"),
        (lambda b: b.update(under="cover"), "the board"),
    ],
)
def test_a_board_that_is_not_its_position_is_a_fault(change, at):
    wrong = board()
    change(wrong)
    assert at in [f.at for f in checks.on_the_board(wrong, {})]


def test_a_board_on_its_way_is_not_judged_by_where_its_pieces_are():
    moving = board(moving=True)
    moving["pieces"].pop()
    assert checks.on_the_board(moving, {}) == []


def test_a_picture_that_was_another_piece_before_is_a_fault():
    art = {}
    checks.on_the_board(board(), art)
    other = board("4k3/8/8/8/8/8/4R3/4K3 w - - 0 1")
    next(p for p in other["pieces"] if p["on"] == "e2")["art"] = "white pawn"
    assert "drawn" in [f.at for f in checks.on_the_board(other, art)]


def test_a_position_follows_from_another_by_so_many_moves():
    one = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
    assert checks.follows(START, one, 1) and checks.follows(START, START, 0)
    assert not checks.follows(one, START, 2)


# ---------- the rest of the page ----------


def test_what_is_wrong_on_a_page_is_named_and_what_is_right_is_not():
    assert checks.standing(page(controls=[control()], shares=[["57%", "43%"], ["100", "0"], ["57%"]]), {}) == []
    assert kinds_of(checks.standing(page(shares=[["57%", "44%"]]), {})) == ["says something wrong"]
    assert kinds_of(checks.standing(page(sideways=12), {})) == ["sideways"]
    assert kinds_of(checks.standing(page(words=0), {})) == ["broken"]
    assert kinds_of(checks.standing(page(controls=[control(name="")]), {})) == ["no name"]
    assert kinds_of(checks.standing(page(controls=[control(under="Coach")]), {})) == ["out of reach"]
    assert kinds_of(checks.standing(page(controls=[control(left=[80, 6])]), {})) == ["out of reach"]
    assert checks.standing(page(controls=[control(left=[80, 6], moving=True), control(left=[80, 20])]), {}) == []


def test_what_fails_without_a_connection_is_no_fault():
    base = "http://127.0.0.1:1"
    refused = {"what": "answer", "text": f"{base}/api/games/900000121?x=1", "status": 500, "method": "GET", "said": "no",  # noqa: E501
               "offline": False}  # fmt: skip
    (fault,) = checks.of_events([refused], base)
    assert (fault.kind, fault.at) == ("failed request", "500 /api/games/#")
    assert checks.of_events([refused | {"offline": True}], base) == []
    loud = {"what": "console", "text": "Failed to load resource: 500", "offline": False}
    assert checks.of_events([loud], base) == []
    assert kinds_of(checks.of_events([loud | {"what": "error", "text": "TypeError: x"}], base)) == ["broken"]


def test_an_error_in_the_words_of_the_server():
    text = 'INFO ok\nTraceback (most recent call last):\n  File "a.py", line 1, in f\n    x\nKeyError: 3\nINFO ok\n'
    gone = "Traceback (most recent call last):\n  File x\nConnectionResetError: [WinError 10054] closed\n"
    assert checks.of_log(gone) == []
    (fault,) = checks.of_log(text)
    assert fault.kind == "broken" and "KeyError" in fault.says


# ---------- chess ----------


@pytest.mark.parametrize(
    ("fen", "uci", "says", "true"),
    [
        (START, "e2e4", "You play your pawn to e4.", True),
        (START, "e2e4", "You play your pawn to e5.", False),
        (START, "g1f3", "Your knight gives check.", False),
        ("6k1/5ppp/8/8/8/8/8/4R1K1 w - - 0 1", "e1e8", "Checkmate.", True),
        ("6k1/5pp1/8/8/8/8/8/4R1K1 w - - 0 1", "e1e8", "Checkmate.", False),
        ("4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1", "e4d5", "Your pawn takes their pawn on d5.", True),
        ("4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1", "e4d5", "Your pawn takes their knight on d5.", False),
        ("4k3/8/2n5/8/8/8/8/1B2K3 w - - 0 1", "b1e4", "Your bishop attacks their knight on c6.", True),
        ("4k3/8/2n5/8/8/8/8/1B2K3 w - - 0 1", "b1d3", "Your bishop attacks their knight on c6.", False),
        # A piece that steps in between protects what stands behind it.
        ("4k3/8/2n2R2/2b5/8/8/8/4K3 b - - 0 1", "c5d6", "You protect your knight on c6.", True),
        ("4k3/8/2n2R2/2b5/8/8/8/4K3 b - - 0 1", "c5b6", "You protect your knight on c6.", False),
        (START, "e2e4", "A sentence that nobody has thought of.", True),
        (START, "e2e5", "", False),
    ],
)
def test_the_rules_say_which_sentence_is_false(fen, uci, says, true):
    assert (truth.untrue(fen, [{"uci": uci, "says": says}]) == "") is true


# ---------- fewer steps, and a script ----------


def test_sentences_that_are_false_in_the_same_way_are_one_bug():
    def one(taker, taken, at):
        says = f"“The {taker} takes your {taken} on {at}.” is said of Nxd4 in {START}, and something else takes, or is taken."  # noqa: E501
        return facts.Untruth(f"sentence-{at}", says, [])

    assert one("knight", "knight", "d4").shape == one("rook", "rook", "a8").shape
    assert (
        one("knight", "knight", "d4").shape != facts.Untruth("puzzle-1", "The puzzle 1 takes Nf3 for right.", []).shape
    )


def test_a_board_that_only_shows_a_move_is_not_asked_for_the_best_one(tmp_path):
    page = tmp_path / "engine" / "src" / "chess_coach" / "knowledge" / "first-steps" / "1-pawn.md"
    page.parent.mkdir(parents=True)
    page.write_text(
        "- `k7/8/8/8/8/8/4P3/7K w - - 0 1` | legal e4 | e4 | name: How\n- `start` | best e4 | e4\n", "utf-8"
    )
    at = "/api/encyclopedia/first-steps/1-pawn"
    assert [facts._only_shows(tmp_path, at, n) for n in (0, 1, 2)] == [True, False, False]


def test_what_a_line_wins_is_counted_when_nothing_is_being_taken():
    board = truth.chess.Board("r1bqk2r/pppp1ppp/2nb1n2/4p3/2BPP3/5N2/PPP2PPP/RNBQ1RK1 b kq - 2 5")
    line = [board.push_san(san) for san in ["O-O", "c3", "Be7", "dxe5", "Nxe4", "Re1", "Ng5"]]
    start = truth.chess.Board("r1bqk2r/pppp1ppp/2nb1n2/4p3/2BPP3/5N2/PPP2PPP/RNBQ1RK1 b kq - 2 5")
    assert truth._ends(start, line, start.turn) == 0  # a pawn each, although Black takes one last
    assert truth._ends(start, line[:4], start.turn) == 0  # it stops while something is being taken


def test_the_steps_that_matter_are_left():
    steps = [
        Step("opens", ("",)),
        *(Step("waits", (n,)) for n in range(12)),
        Step("presses", ("Hint",)),
        Step("reloads"),
    ]
    finding = Finding(
        Fault("stuck", "x", "After a hint the page is stuck."), 1, "desk", False, steps, ["/thread/a"] * len(steps)
    )
    tried = []

    def met(some):
        tried.append(some)
        return Step("presses", ("Hint",)) in some and Step("reloads") in some and some[0].verb == "opens"

    assert shorten(finding, met)
    assert [s.verb for s in finding.steps] == ["opens", "presses", "reloads"]
    assert len(tried) < 40
    text = writing.script(finding)
    assert listed.complaints(text) == []
    assert listed.read(text, "x").says == "After a hint the page is stuck."


def test_what_does_not_come_again_is_not_shortened():
    finding = Finding(Fault("stuck", "x", ""), 1, "desk", False, [Step("opens", ("",))], ["/"])
    assert not shorten(finding, lambda steps: False)


def test_a_step_that_is_not_possible_is_passed_over():
    class Nobody:
        def presses(self, name):
            raise CannotError(name)

        def waits(self, seconds):
            pass

    assert not do(Nobody(), Step("presses", ("x",)))
    assert do(Nobody(), Step("waits", (1,)))


def test_a_walk_that_changed_more_than_what_is_saved_gets_another_server(tmp_path):
    begun = []

    def begins():
        data = tmp_path / str(len(begun))
        data.mkdir()
        (data / "games.parquet").write_text("30 games", encoding="utf-8")
        begun.append(data)
        return f"http://127.0.0.1:{len(begun)}", data

    ended = []
    on = ground.Ground(begins, lambda: ended.append(on.url))
    on.begin()
    (on.data / "server.log").write_text("", encoding="utf-8")
    (on.data / "player.json").write_text("{}", encoding="utf-8")
    on.fresh()
    assert (ended, on.url, on.data) == (["http://127.0.0.1:1"], "http://127.0.0.1:2", begun[1])


def test_the_tour_asks_only_for_what_a_person_does():
    does, devices = listed._words_of_player()
    assert {step.verb for _, _, steps in tour.TOUR for step in steps} <= does
    assert {device for device, _, _ in tour.TOUR} <= devices
    assert tour.weight({"lost work: a move": "", "no name: x": ""}) == kinds.weight("lost work") + kinds.weight(
        "no name"
    )


# ---------- what a round is worth ----------


def test_only_bugs_that_show_and_are_new_count():
    other = GOOD.replace("The move was not taken back.", "Another look.")
    new = [listed.read(GOOD, "new"), listed.read(GOOD, "again"), listed.read(other, "nothing"),
           listed.read(other.replace("def proof", "def x"), "broken")]  # fmt: skip
    said = walks.sort(new, [], {"new": [WRONG] * 3, "again": [WRONG] * 3, "nothing": [WRONG, RIGHT, WRONG]})
    assert (list(said["shown"]), list(said["twice"]), list(said["nothing"])) == (
        ["new"],
        ["again"],
        ["nothing", "broken"],
    )
    assert walks.sort(new[:1], [listed.read(GOOD, "old")], {"new": [WRONG] * 3})["twice"] == {"new": "it is old again"}
    assert walks.sort(new[:1], [], {"new": [LOST] * 3})["shown"] == {}


def test_the_list_that_is_there_is_in_order():
    for state in ("open", "mended"):
        proofs = listed.those(state)
        for n, proof in enumerate(proofs):
            assert listed.complaints(proof.text) == [], proof.name
            assert listed.twins(proof, proofs[:n]) == [], proof.name
    assert json.dumps([p.name for p in listed.those("open")])


def test_a_round_adds_scripts_to_the_list_and_changes_none_that_is_there():
    loop, name = book.loop("walks"), "loops/proofs/open/a-new-one.py"
    assert book.allowed(name, loop.may) and not book.forbidden(name, True, loop)
    assert book.forbidden(name, False, loop)
    assert not book.allowed("loops/proofs/mended/a-new-one.py", loop.may)
    assert book.forbidden("loops/walking/checks.py", True, loop)
