"""Stockfish's verdict on moves that no review has, with the real engine."""

import chess
import chess.engine
import pytest

from chess_coach import commentary, exchange, level, play, state, triage, verdict
from chess_coach.coach import engine
from tests import games

# White's queen can take a pawn that a knight guards.
HANGS = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


@pytest.fixture
def practice(data_dir):
    """A practice game with these moves already played."""
    state.init()

    def made(fen: str, color: str, *sans: str) -> dict:
        b = chess.Board(fen)
        ucis = [b.push_san(s).uci() for s in sans]
        sim = state.add_simulation(fen, color, 3, None, None)
        assert state.save_simulation(sim["id"], ucis, None, expected=[])
        return play.compare(sim["id"])

    return made


def test_the_costliest_move_is_named_with_its_reason(practice):
    out = practice(HANGS, "white", "Nf3", "Nf6", "Qxe5+", "Nxe5", "Nxe5", "d6", "a3", "dxe5")
    worst = out["costliest"]
    assert out["color"] == "white"
    assert (worst["index"], worst["move"], worst["label"]) == (2, "4.Qxe5+", "Blunder")
    assert worst["comment"].startswith("Lets them win") and "Your win chance went from" in worst["comment"]
    assert worst["win_after"] < worst["win_before"] - 20
    assert [m["san"] for m in worst["line"][:2]] == ["Qxe5+", "Nxe5"]
    assert [m["says"] for m in worst["line"][:2]] == [
        "Your queen takes their pawn on e5, with check.",
        "They get a queen for their pawn.",
    ]
    b = chess.Board(worst["fen"])
    assert worst["best_line"][0]["uci"] != worst["uci"]
    for m in worst["line"]:
        assert b.san_and_push(chess.Move.from_uci(m["uci"])) == m["san"]


def test_the_moves_of_the_other_side_are_not_the_players(practice):
    assert practice(HANGS, "black", "Qxe5+", "Nxe5")["costliest"] is None
    # White gives the queen, Black does not take it: each side has a bad move, and each player hears of their own.
    assert practice(HANGS, "black", "Qxe5+", "Be7")["costliest"]["move"] == "3...Be7"
    assert practice(HANGS, "white", "Qxe5+", "Be7")["costliest"]["move"] == "3.Qxe5+"


def test_a_game_without_a_bad_move_says_so(practice):
    out = practice(chess.STARTING_FEN, "white", "e4", "e5", "Nf3", "Nc6")
    assert out["costliest"] is None and 45 < out["win_now"] < 60
    assert practice(chess.STARTING_FEN, "white")["costliest"] is None


def played_from(fen: str, *sans: str) -> chess.Board:
    b = chess.Board(fen)
    for san in sans:
        b.push_san(san)
    return b


@pytest.mark.parametrize("fen, sans, lost", [
    (HANGS, ("Qxe5+", "Nxe5"), [(0, 8, "a queen for a pawn")]),
    # An even trade gives nothing away, whoever takes first, and a pawn is told as a pawn.
    ("4k3/8/2p5/3n4/8/2N5/8/4K3 w - - 0 1", ("Nxd5", "cxd5", "Kd2"), []),
    ("4k3/8/2p5/3n4/8/2N1P3/3P4/4K3 w - - 0 1", ("e4", "Nxc3", "dxc3"), []),
    ("4k3/8/8/4p3/3P4/8/8/4K3 w - - 0 1", ("Ke2", "exd4", "Kd3"), [(0, 1, "a pawn")]),
    ("4k3/8/8/8/8/3n4/8/R3K3 w Q - 0 1", ("Kd1", "Nb2+", "Kc1", "Kd7", "Ra2", "Kd6", "Ra1", "Kd5"), []),
])  # fmt: skip
def test_what_a_game_gave_away(fen, sans, lost):
    b = played_from(fen, *sans)
    given = exchange.given_away(b.root(), [m.uci() for m in b.move_stack], chess.WHITE)
    assert [(g.index, g.points, g.won) for g in given] == lost


def test_a_piece_given_for_a_mate_is_not_a_piece_lost(data_dir):
    """The queen goes to h7 and is taken, and the rook mates: nothing was lost that mattered."""
    start = "5r1k/4Nppp/8/7Q/8/3R4/5PPP/6K1 w - - 0 1"
    assert verdict.piece_lost(played_from(start, "Qxh7+", "Kxh7", "Rh3#"), "white") is None
    assert verdict.piece_lost(played_from(HANGS, "Qxe5+", "Nxe5"), "white")["won"] == "a queen for a pawn"


def test_who_hears_of_the_piece_and_who_of_the_win_chance(data_dir):
    b = played_from(chess.STARTING_FEN, *games.A_ROOK_LOST.split())
    assert verdict.to_look_at(b, "white")["move"] == "6.Ra3"
    level.say("club")
    assert verdict.to_look_at(b, "white")["move"] == "4.h4"


def test_only_the_worst_suspects_are_searched_in_full(monkeypatch):
    searched = []

    def evaluate(b, depth, game_id):
        searched.append(depth)
        return (-300 if b.turn == chess.BLACK else 300), None, []  # every move of White's looks terrible

    monkeypatch.setattr(verdict, "evaluate", evaluate)
    b = chess.Board()
    for _ in range(10):
        for san in ("Nf3", "Nf6", "Ng1", "Ng8"):
            b.push_san(san)
    verdict.costliest(b, "white")
    assert searched.count(verdict.DEPTH) <= 2 * verdict.SUSPECTS + 2


def test_a_mistake_the_scan_misses_is_still_found(monkeypatch):
    b = chess.Board()
    b.push_san("f3")
    after = b.fen()
    b.push_san("e5")

    def evaluate(at, depth, game_id):
        seen = depth == verdict.DEPTH and at.fen() == after
        return (-200 if seen else 20), None, [next(iter(at.legal_moves))]

    monkeypatch.setattr(verdict, "evaluate", evaluate)
    assert verdict.costliest(b, "white")["move"] == "1.f3"


@pytest.mark.parametrize("fen, san, before, after, said", [
    # The queen could take the rook as well, and Bc4 would then pin it.
    ("6k1/3q1p1p/8/6p1/8/1P3RP1/PN4K1/5B2 w - - 0 32", "Rxf7", (100, ["Bc4", "Kg7", "Nd3"]),
     (-200, ["Kxf7", "Bc4+", "Kg6"]), "Lets them win a rook for a pawn: the king on g8 guarded f7. "),
    # A pawn can take the bishop on h6, and another one the knight on e5.
    ("6k1/6p1/3p3B/4N3/8/8/5PPP/6K1 w - - 0 32", "h3", (700, ["Bxg7", "dxe5", "Bxe5"]),
     (300, ["dxe5", "Be3", "Kf7"]), "Lets them take your knight on e5 for nothing with 32...dxe5. "),
])  # fmt: skip
def test_the_last_move_is_told_by_the_reply_that_stockfish_found(monkeypatch, fen, san, before, after, said):
    _fixed(monkeypatch, fen, before, after)
    worst = verdict.costliest(played_from(fen, san), "white")
    assert [m["san"] for m in worst["line"][:2]] == [san, after[1][0]]
    assert worst["comment"].startswith(said)


def test_a_mate_that_was_there_a_move_sooner_is_counted(monkeypatch):
    """Queen against king: every move kept the win, and the coach said it was as good as Stockfish's."""
    b = chess.Board("7k/8/5K2/8/8/8/8/Q7 w - - 0 1")
    for san in ("Qa2", "Kh7", "Qg2", "Kh8", "Qg7#"):
        b.push_san(san)
    own = [{"mine": i % 2 == 0, "eval_before_cp": cp} for i, cp in enumerate((9998, 9998, 9998, 9999, 9999))]
    monkeypatch.setattr(verdict, "_played", lambda *a: own)
    assert verdict.mate_sooner(b, "white") == 1
    assert verdict.mate_sooner(b, "black") == 0
    b.pop()
    assert verdict.mate_sooner(b, "white") == 0


def test_the_smallest_slip_is_only_named_from_a_full_search(monkeypatch):
    b = chess.Board()
    for san in ("Nf3", "Nf6", "Ng1", "Ng8", "Nc3", "Nc6", "Nb1", "Nb8", "Nh3", "Nh6"):
        b.push_san(san)
    # The scan sees White lose a little with every move, a full search sees nothing lost.
    monkeypatch.setattr(
        verdict,
        "evaluate",
        lambda at, depth, game_id: (
            0 if depth == verdict.DEPTH else 10 if at.turn == chess.WHITE else -10,
            None,
            [next(iter(at.legal_moves))],
        ),
    )
    assert verdict.costliest(b, "white") is None and verdict.smallest_slip(b, "white") is None


def test_a_wrong_answer_shows_what_it_runs_into(built):
    out = verdict.runs_into(HANGS, "Qxe5+")
    assert out["label"] == "Blunder" and out["win_after"] < out["win_before"] - 20
    assert out["comment"].startswith("Lets them win") and "the knight on c6 guarded e5" in out["comment"]
    assert out["line"][:2] == [
        {"uci": "h5e5", "san": "Qxe5+", "says": "Your queen takes their pawn on e5, with check.", "attacks": []},
        {"uci": "c6e5", "san": "Nxe5", "says": "They get a queen for their pawn.", "attacks": []},
    ]
    b = chess.Board(HANGS)
    b.push_san("Qxe5+")
    assert out["fen"] == b.fen()


# 12.Nxf6+ has just taken a knight, which Black takes back with the bishop.
TAKEN = "rnbqr1k1/ppp2pbp/5np1/3N2B1/2P1p3/3BPN1P/PP3PP1/R2QK2R w KQ - 0 12"
TO_TAKE_BACK = "rnbqr1k1/ppp2pbp/5Np1/6B1/2P1p3/3BPN1P/PP3PP1/R2QK2R b KQ - 0 12"


def test_a_wrong_answer_that_does_not_take_back_leaves_a_piece_down(built):
    """It was told "Lets them win a pawn, starting with 13.Nxe4" for a fall of 80 points."""
    out = verdict.runs_into(TO_TAKE_BACK, "Kh8", "d5f6", TAKEN)
    assert out["win_before"] - out["win_after"] > 60
    assert out["why"].startswith("Leaves you a knight") and out["why"].endswith("down.")
    assert out["comment"].startswith(f"{out['why']} Your win chance would be ")
    assert out["line"][0]["san"] == "Kh8" and len(out["line"]) > 1  # their best line is still what there is to see


def test_a_line_that_stops_early_is_followed_to_what_it_comes_to(monkeypatch):
    """Stockfish gave 32...Bd4+ 33.Ke2 and no more, which does not show that the rook falls."""
    before = "6k1/rR3p1p/6p1/3pP3/P4P2/2b4P/5KP1/8 w - - 0 32"
    fen = "6k1/R4p1p/6p1/3pP3/P4P2/2b4P/5KP1/8 b - - 0 32"
    further = {"Bd4+ Ke2": ["Bxa7", "Kd3", "Kg7"]}
    _fixed(monkeypatch, fen, (-427, ["Bd4+", "Ke2"]), (655, ["Ke2", "h5", "g4", "hxg4", "hxg4", "Bb4", "Kd3"]), further)
    assert verdict.runs_into(fen, "Kf8", "b7a7", before)["why"] == "Does not get your rook back."


def test_a_long_trade_is_counted_to_its_end(monkeypatch):
    """After eight moves a pawn is still to be taken, and the queen that fell long before did not count."""
    fen = "4r1rk/p7/1p1p1p1p/2pP1P2/2P1P1q1/P4R2/4Q1PP/4R1K1 b - - 4 23"
    best = ["Rxe4", "Kf1", "Rxe2", "Rxe2", "b5", "Rg3", "Qf4+", "Kg1", "Qd4+", "Kf1", "Rxg3", "hxg3", "Qxc4", "Ke1"]
    _fixed(monkeypatch, fen, (-568, best), (139, ["g3", "h5", "Kg2", "Qg5", "Qf2", "h4", "g4"]))
    assert verdict.runs_into(fen, "Kh7")["why"] == "There was material to win."


def test_a_wrong_answer_that_allows_mate_is_played_to_the_mate(built):
    out = verdict.runs_into("r5k1/5ppp/8/8/8/8/1R3PPP/6K1 w - - 0 1", "Rb7")
    assert out["comment"].startswith("Allows mate in 2. Your win chance would be ") and "from" not in out["comment"]
    assert [m["san"] for m in out["line"]] == ["Rb7", "Ra1+", "Rb1", "Rxb1#"]
    assert out["line"][-1]["says"] == "That is checkmate."


def _fixed(
    monkeypatch,
    fen: str,
    before: tuple[int, list[str]],
    after: tuple[int, list[str]],
    further: dict[str, list[str]] | None = None,
) -> None:
    """Stockfish's answers in `fen` and after any move from it: centipawns for White, and a line. Where such a line
    ends it has no more to say, except what `further` has under its moves."""

    def evaluate(b, depth=18, game_id=None):
        since = b.ply() - chess.Board(fen).ply()
        ends = {_played(fen, before[1]): before[1]}
        if since > 1 or b.epd() in ends:
            sans = (further or {}).get(" ".join(ends.get(b.epd(), [])), [])
            cp = before[0]
        else:
            cp, sans = after if since else before
        c = b.copy()
        return cp, None, [c.push_san(san) for san in sans]

    monkeypatch.setattr(verdict, "evaluate", evaluate)


def _played(fen: str, sans: list[str]) -> str:
    b = chess.Board(fen)
    for san in sans:
        b.push_san(san)
    return b.epd()


@pytest.mark.parametrize("said, change", [
    ("new", "the pawn on f3 guarded e4."), ("club", "Your win chance would be 8%."),
    ("strong", "Your win chance would be 8%."),
])  # fmt: skip
def test_a_wrong_answer_in_an_ending_is_looked_at_deeper(data_dir, monkeypatch, said, change):
    """53...e4+ is only +1.0 for White at depth 18, and is lost. Whoever reads numbers is told this one as a chance."""
    fen, depths = "8/8/8/2k1p1pp/p1P2p2/P2K1P1P/6P1/8 b - - 0 53", []

    def search(b, depth):
        depths.append(depth)
        cp, line = (-510, "h4 Kd2 Kd4 c5 Kxc5 Kd3 Kd5") if b.fen() == fen else (
            650 if depth == triage.PAWNS_DEPTH else 100, "fxe4 Kd6 h4 g4 Kc3 Ke5 Kb4")  # fmt: skip
        c = b.copy()
        return {"score": chess.engine.PovScore(chess.engine.Cp(cp), chess.WHITE),
                "pv": [c.push_san(san) for san in line.split()]}  # fmt: skip

    monkeypatch.setattr(verdict.explain, "_search", search)
    level.say(said)
    assert verdict.runs_into(fen, "e4+")["comment"].endswith(change)
    assert depths == [triage.PAWNS_DEPTH] * 2
    rooks = chess.Board("4r1k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1")
    assert [verdict.explain.deep_enough(b) for b in (rooks, chess.Board())] == [triage.ENDING_DEPTH, verdict.DEPTH]


def test_a_loss_far_down_the_line_is_not_what_the_answer_runs_into(monkeypatch):
    # Instead of mate the rook steps aside. Black wins a pawn some ten moves later, which explains nothing now.
    fen = "3q2k1/5ppp/8/8/8/8/P4PPP/3R2K1 w - - 0 1"
    far = ["g6", "g3", "Kg7", "Rf1", "Qa5", "Ra1", "Qd2", "h3", "Qb2", "Re1", "Qxa2", "Kg2"]
    _fixed(monkeypatch, fen, (9999, ["Rxd8#"]), (-420, far))
    out = verdict.runs_into(fen, "Rb1")
    assert out["comment"] == "There was checkmate." and len(out["line"]) == 2
    _fixed(monkeypatch, fen, (900, ["Rxd8#"]), (-420, far))  # the same where the lead was no mate
    out = verdict.runs_into(fen, "Rb1")
    assert out["comment"].startswith("Turns a won game into a lost one.") and len(out["line"]) == 2


def test_the_better_move_is_not_given_away_a_move_later(monkeypatch):
    """The knight can still take the queen after a waiting move, and Stockfish's line would say so."""
    fen = "3q2k1/5ppp/4N3/8/8/8/5PPP/6K1 w - - 0 1"
    _fixed(monkeypatch, fen, (600, ["Nxd8"]), (100, ["h6", "Nxd8"]))
    found = commentary.RunsInto("Lets them win something.", 5, "Lets them win something.")
    monkeypatch.setattr(commentary, "runs_into", lambda rows, i, numbers: found)
    assert [m["san"] for m in verdict.runs_into(fen, "h3")["line"]] == ["h3", "h6"]


def test_a_harmless_answer_is_not_called_bad(built):
    out = verdict.runs_into(chess.STARTING_FEN, "Nf3")
    assert out["label"] is None and "win chance" not in out["comment"]
    assert [m["san"] for m in out["line"]] == ["Nf3"]


@pytest.mark.parametrize("less, label", [(0, None), (30, None), (50, None), (60, "Inaccuracy"), (150, "Mistake")])
def test_a_move_that_a_puzzle_refuses_is_never_called_good(monkeypatch, less, label):
    """The puzzle's search and this one can disagree close to the limit, and then the puzzle's word counts."""
    _fixed(monkeypatch, HANGS, (100, ["Qd1"]), (100 - less, ["Nf6"]))
    out = verdict.runs_into(HANGS, "Qh4")
    assert out["label"] == label and len(out["line"]) == (2 if label else 1)
    assert ("better one" in out["comment"]) == (label is None)


@pytest.mark.parametrize("fen, move", [
    ("nonsense", "e4"), (chess.STARTING_FEN, "e5"), ("8/8/8/8/8/8/8/8 w - - 0 1", "e4"),
    ("7k/5KQ1/8/8/8/8/8/8 b - - 0 1", "Kh7"),
])  # fmt: skip
def test_a_wrong_answer_that_cannot_be_judged(data_dir, fen, move):
    with pytest.raises(verdict.VerdictError):
        verdict.runs_into(fen, move)


@pytest.mark.parametrize("lead", [
    ("d5f6", None), (None, TAKEN), ("d5f6", TO_TAKE_BACK), ("d5c7", TAKEN), ("d5", TAKEN), ("d5f6", "nonsense"),
])  # fmt: skip
def test_a_last_move_that_does_not_lead_to_the_position_is_refused(data_dir, lead):
    with pytest.raises(verdict.VerdictError):
        verdict.runs_into(TO_TAKE_BACK, "Kh8", *lead)
