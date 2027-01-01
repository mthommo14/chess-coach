import copy
from datetime import UTC, datetime

import chess
import chess.engine
import pytest

from chess_coach import catalog, exchange, puzzles, stockfish, validate

# Scholar's mate pattern: Black's ...Nf6?? lets White play Qxf7#.
BEFORE = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3"
FEN = "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4"


def tactic() -> dict:
    return {
        "id": "mine:1:7:missed_chance", "source": "mine", "kind": "tactic", "flavour": "missed_chance",
        "fen": FEN, "orientation": "white",
        "lead_in": {"uci": "g8f6", "san": "Nf6"}, "fen_before_lead_in": BEFORE,
        "solution": [{"uci": "h5f7", "san": "Qxf7#"}], "acceptable": [],
        "played": {"uci": "h5f3", "san": "Qf3", "loss": 0.45}, "refutation": [],
        "themes": ["mateIn1", "opening"], "rating": None, "opening": None, "phase": "opening", "cluster": None,
        "game": None, "explanation": "x",
    }  # fmt: skip


def safe() -> dict:
    p = tactic() | {"id": "mine:1:7:safe_move", "kind": "safe_move", "flavour": "safe_move", "solution": []}
    p["acceptable"] = [{"uci": "h5f7", "san": "Qxf7#", "win": 100.0}, {"uci": "d2d3", "san": "d3", "win": 96.0}]
    p["refutation"] = [{"uci": "c6d4", "san": "Nd4"}]
    return p


def test_valid_puzzles_pass():
    assert validate.problems(tactic()) == []
    assert validate.problems(safe()) == []


@pytest.mark.parametrize(
    ("mutate", "message"),
    [
        (lambda p: p.update(fen="not a fen"), "bad fen"),
        (lambda p: p.update(orientation="black"), "orientation"),
        (lambda p: p["solution"].append({"uci": "e8e7", "san": "Ke7"}), "odd length"),
        (lambda p: p.update(solution=[{"uci": "h5h8", "san": "Qh8"}]), "illegal"),
        (lambda p: p.update(solution=[{"uci": "h5f7", "san": "Qf7"}]), "san"),
        (lambda p: p.update(lead_in={"uci": "g8h6", "san": "Nh6"}), "does not lead"),
        (lambda p: p.update(lead_in=None), "both be set"),
        (lambda p: p.update(flavour="safe_move"), "does not match"),
        (lambda p: p.update(acceptable=[{"uci": "d2d3", "san": "d3", "win": 50}]), "empty for a tactic"),
    ],
)
def test_validator_catches_tactic_problems(mutate, message):
    p = copy.deepcopy(tactic())
    mutate(p)
    assert any(message in s for s in validate.problems(p)), validate.problems(p)


@pytest.mark.parametrize(
    ("mutate", "message"),
    [
        (lambda p: p.update(solution=[{"uci": "h5f7", "san": "Qxf7#"}]), "empty for safe_move"),
        (lambda p: p.update(acceptable=[]), "at least one"),
        (lambda p: p["acceptable"].reverse(), "sorted"),
        (lambda p: p["acceptable"].append({"uci": "h5f3", "san": "Qf3", "win": 10.0}), "listed as acceptable"),
        (lambda p: p.update(acceptable=[{"uci": "a1a8", "san": "Ra8", "win": 90.0}]), "illegal"),
        (lambda p: p.update(refutation=[{"uci": "e8e7", "san": "Ke7"}, {"uci": "a1a8", "san": "x"}]), "refutation"),
    ],
)
def test_validator_catches_safe_move_problems(mutate, message):
    p = copy.deepcopy(safe())
    mutate(p)
    assert any(message in s for s in validate.problems(p)), validate.problems(p)


def test_validator_rejects_game_over_position():
    p = tactic() | {"fen": "r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4", "orientation": "black"}
    p |= {"lead_in": None, "fen_before_lead_in": None}
    assert any("game over" in s for s in validate.problems(p))


def _info(cp=None, mate=None, move="e2e4"):
    score = chess.engine.Mate(mate) if mate is not None else chess.engine.Cp(cp)
    return {"score": chess.engine.PovScore(score, chess.WHITE), "pv": [chess.Move.from_uci(move)]}


def test_clearly_best():
    board = chess.Board()
    assert puzzles.clearly_best([_info(500), _info(0)], chess.WHITE, board) == (True, "")  # 86.3 vs 50
    assert puzzles.clearly_best([_info(350), _info(20)], chess.WHITE, board) == (False, "not_clearly_best")
    assert puzzles.clearly_best([_info(199), _info(-300)], chess.WHITE, board) == (False, "not_winning")
    assert puzzles.clearly_best([_info(600), _info(450)], chess.WHITE, board) == (False, "not_clearly_best")
    assert puzzles.clearly_best([_info(mate=3), _info(100)], chess.WHITE, board) == (True, "")
    assert puzzles.clearly_best([_info(mate=3), _info(mate=4)], chess.WHITE, board) == (False, "not_clearly_best")
    assert puzzles.clearly_best([_info(mate=1), _info(mate=1)], chess.WHITE, board) == (True, "")
    # From Black's side the same scores are losing.
    assert puzzles.clearly_best([_info(500), _info(0)], chess.BLACK, board)[1] == "not_winning"
    only = chess.Board("k7/8/1K6/8/8/8/8/1R6 b - - 0 1")
    assert only.legal_moves.count() == 1
    assert puzzles.clearly_best([_info(mate=-2)], chess.BLACK, only) == (False, "only_move")


def test_win_gap_is_the_lichess_threshold():
    # 35 points on 0-100 is the Lichess generator's 0.7 on -1..1.
    assert pytest.approx(0.7 * 50) == puzzles.MIN_GAP


@pytest.mark.parametrize(
    ("cp", "said"),
    [(-700, "you were losing"), (-100, "you were worse"), (40, "the game was about level"), (300, "you were winning")],
)
def test_what_came_of_a_move_is_told_without_a_number(cp, said):
    """It said "the game was losing (-7.0)" to Black, beside a board that counts for White."""
    assert puzzles._went("12...Nxc3", cp) == f"You played 12...Nxc3, and {said}."
    assert puzzles._went("12...Nxc3", -9998) == "You played 12...Nxc3, which let them mate in 2."


def test_a_piece_that_is_lost_where_the_line_stops_is_not_won():
    """ "Wins a queen and a knight": anybody would take the knight on c3 back with the next move."""
    fen = "r6r/pp2k1pp/2np4/q4Q2/4n3/2N1P3/PPP2PPP/R3KBNR b KQ - 2 12"
    lead = ("r6r/pp2k1pp/2np4/qN3Q2/4n3/4P3/PPP2PPP/R3KBNR w KQ - 1 12", "b5c3")
    line = ["a5f5", "g1f3", "e4c3", "f1d3"]  # and from here on the two searches of the puzzle went on like this
    for on in ([], ["f5a5", "b2c3", "a5c3"], ["c3e4", "e1g1"]):
        assert puzzles._gain(fen, [*line, *on], chess.BLACK, lead) == "a queen"
    assert puzzles._gain(fen, line[:1], chess.BLACK, lead) == "a queen"
    # White took the queen with the move before, for its own: the move that is asked about has not cost it.
    before = "rnb1kbnr/ppp2ppp/8/3q4/2B1P3/2p5/PP3PPP/RNB1K1NR w KQkq - 0 6"
    fen = "rnb1kbnr/ppp2ppp/8/3B4/4P3/2p5/PP3PPP/RNB1K1NR b KQkq - 0 6"
    line = ["g8f6", "b1c3", "f6d5", "e4d5", "c8f5", "g1f3", "b8a6", "e1g1", "e8c8", "f3e5", "f5g6", "e5g6", "h7g6"]
    assert puzzles._gain(fen, line, chess.WHITE, (before, "c4d5")) != "a queen"


def _event(**kw) -> dict:
    base = {
        "event_id": "1:7", "game_id": "1", "ply": 7, "move_no": 4, "my_color": "white", "kind": "missed_chance",
        "fen_before": FEN, "uci": "h5f3", "san": "Qf3", "best_uci": "h5f7", "best_san": "Qxf7#",
        "best_line": "Qxf7#", "punish_line": "Nd4 Qd3", "loss": 0.45, "win_before": 99.0, "win_after": 55.0,
        "cp_before": 9999, "cp_after": 40, "prev_fen": BEFORE, "prev_uci": "g8f6", "prev_san": "Nf6",
        "phase": "opening", "opening": "Kings Pawn Opening", "opening_family": "Kings Pawn Opening", "cluster_id": 2,
    }  # fmt: skip
    return base | kw


def test_candidates_flavours_and_ids():
    import polars as pl

    ev = pl.DataFrame([_event(), _event(event_id="1:9", ply=9, kind="error", loss=0.08)])
    cands = puzzles.candidates(ev)
    assert [(c.id, c.flavour) for c in cands] == [
        ("mine:1:7:missed_chance", "missed_chance"),
        ("mine:1:7:refute_mine", "refute_mine"),
        ("mine:1:7:safe_move", "safe_move"),
    ]  # the 0.08 error is below the 0.10 band: no refute or safe-move puzzle
    refute = cands[1]
    assert refute.lead_in == "h5f3" and refute.fen_before_lead_in == FEN
    assert chess.Board(refute.fen).turn == chess.BLACK
    assert refute.stored_cp == -40 and cands[0].stored_cp == 9999


GAME = {"url": "https://www.chess.com/game/live/1", "end_time": datetime(2026, 11, 2, 3, 0, tzinfo=UTC),
        "opp_username": "someone", "opp_rating": 1150}  # fmt: skip


def test_build_missed_chance_is_valid_and_explained():
    c = puzzles.candidates(__import__("polars").DataFrame([_event()]))[0]
    row = puzzles.build(c, {"ok": True, "cp": 9999, "line": ["h5f7"]}, GAME, 2)
    p = catalog.mine_to_api(row, {2: "Missed mates"})
    assert validate.problems(p) == []
    assert p["cluster"] == {"id": 2, "title": "Missed mates"}
    assert p["played"] == {"uci": "h5f3", "san": "Qf3", "loss": 0.45}
    assert "mateIn1" in p["themes"] and "opening" in p["themes"]
    assert p["game"]["ended_at"] == "2026-11-02T03:00:00Z" and p["game"]["my_color"] == "white"
    assert p["explanation"] == "After 3...Nf6, 4.Qxf7# mates. You played 4.Qf3, and the game was about level."


def test_build_safe_move_is_valid():
    c = puzzles.candidates(__import__("polars").DataFrame([_event()]))[2]
    res = {"ok": True, "acceptable": [["h5f7", 100.0], ["d2d3", 96.0]], "played_win": 55.0, "legal": 40,
           "played_pv": ["c6d4"]}  # fmt: skip
    p = catalog.mine_to_api(puzzles.build(c, res, GAME, None), {})
    assert validate.problems(p) == []
    assert p["refutation"][:2] == [{"uci": "c6d4", "san": "Nd4"}, {"uci": "f3d3", "san": "Qd3"}]
    assert p["cluster"] is None and p["solution"] == []


def test_refute_mine_has_no_played():
    c = puzzles.candidates(__import__("polars").DataFrame([_event()]))[1]
    # After Qf3 Black is not winning in reality; the line here only exercises the plumbing.
    row = puzzles.build(c, {"ok": True, "cp": 250, "line": ["c6d4"]}, GAME, 2)
    p = catalog.mine_to_api(row, {})
    assert p["played"] is None and p["orientation"] == "black"
    assert validate.problems(p) == []


LIB_ROW = {
    "puzzle_id": "00sHx",
    "fen": "q3k1nr/1pp1nQpp/3p4/1P2p3/4P3/B1PP1b2/B5PP/5K2 b k - 0 17",
    "moves": ["e8d7", "a2e6", "d7d8", "f7f8"],
    "rating": 1760,
    "themes": ["mate", "mateIn2", "middlegame", "short"],
    "opening_tags": [],
}


def test_library_convention():
    p = catalog.library_to_api(LIB_ROW)
    assert p["id"] == "lichess:00sHx" and p["flavour"] == "library" and p["source"] == "lichess"
    assert p["fen_before_lead_in"] == LIB_ROW["fen"]
    assert p["lead_in"] == {"uci": "e8d7", "san": "Kd7"}
    board = chess.Board(LIB_ROW["fen"])
    board.push_uci("e8d7")
    assert p["fen"] == board.fen()
    assert [m["uci"] for m in p["solution"]] == ["a2e6", "d7d8", "f7f8"]
    assert p["orientation"] == "white" and p["phase"] == "middlegame" and p["rating"] == 1760
    assert p["played"] is None and p["game"] is None
    assert validate.problems(p) == []


@pytest.mark.parametrize(
    ("fen", "moves", "part"),
    [
        ("r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 3 3", ["f8c5", "f3f7"], "opening"),
        (LIB_ROW["fen"], LIB_ROW["moves"], "middlegame"),
        ("r5k1/5ppp/3b4/4P3/8/7P/5PP1/4R1K1 b - - 0 31", ["d6e5", "e1e5"], "endgame"),
    ],
)
def test_a_library_puzzle_without_a_phase_has_that_of_the_game_it_is_from(fen, moves, part):
    """It begins in the middle of a game, and the numbers of its moves count from the start of that game."""
    row = LIB_ROW | {"fen": fen, "moves": moves, "themes": []}
    assert catalog.library_to_api(row)["phase"] == part


REAL_LIBRARY = (
    __import__("chess_coach.config", fromlist=["ENGINE_ROOT"]).ENGINE_ROOT / "data" / "lichess" / "library.duckdb"
)


@pytest.mark.skipif(not REAL_LIBRARY.exists(), reason="the Lichess library has not been imported on this machine")
def test_known_puzzle_from_the_real_library():
    import duckdb

    con = duckdb.connect(str(REAL_LIBRARY), read_only=True)
    try:
        cur = con.execute("SELECT * FROM puzzles WHERE puzzle_id = '00sHx'")
        row = dict(zip([d[0] for d in cur.description], cur.fetchone(), strict=True))
        assert int(con.execute("SELECT value FROM meta WHERE key = 'row_count'").fetchone()[0]) >= 6_000_000
    finally:
        con.close()
    assert row["fen"] == LIB_ROW["fen"] and list(row["moves"]) == LIB_ROW["moves"]
    p = catalog.library_to_api(row)
    assert p["lead_in"]["uci"] == row["moves"][0] and [m["uci"] for m in p["solution"]] == list(row["moves"][1:])
    assert validate.problems(p) == []


def test_too_many_safe_moves_is_rejected():
    import polars as pl

    safe_c = puzzles.candidates(pl.DataFrame([_event()]))[2]
    tactic_c = puzzles.candidates(pl.DataFrame([_event()]))[0]

    def res(n_ok: int, legal: int) -> dict:
        return {"ok": True, "acceptable": [[f"m{i}", 90.0] for i in range(n_ok)], "legal": legal}

    assert puzzles.rejection(safe_c, res(10, 40)) is None  # exactly a quarter is still a puzzle
    assert puzzles.rejection(safe_c, res(11, 40)) == "too_many_safe_moves"
    assert puzzles.rejection(safe_c, res(17, 20)) == "too_many_safe_moves"  # the K+R v K case from the review
    assert puzzles.rejection(safe_c, {"ok": False, "reason": "no_acceptable_move"}) == "no_acceptable_move"
    assert puzzles.rejection(tactic_c, {"ok": True, "cp": 400, "line": ["h5f7"]}) is None


def test_safe_move_counts_are_stored():
    import polars as pl

    cands = puzzles.candidates(pl.DataFrame([_event()]))
    res = {"ok": True, "acceptable": [["h5f7", 100.0], ["d2d3", 96.0]], "played_win": 55.0, "legal": 40,
           "played_pv": ["c6d4"]}  # fmt: skip
    row = puzzles.build(cands[2], res, GAME, None)
    assert (row["safe_moves"], row["legal_moves"]) == (2, 40)
    tactic = puzzles.build(cands[0], {"ok": True, "cp": 9999, "line": ["h5f7"]}, GAME, None)
    assert tactic["safe_moves"] is None and tactic["legal_moves"] is None
    assert "safe_moves" not in catalog.mine_to_api(row, {})  # the API Puzzle shape is unchanged


def test_numbered_writes_moves_the_way_a_club_player_does():
    assert puzzles.numbered(FEN, ["h5f7"]) == "4.Qxf7#"
    assert puzzles.numbered(BEFORE, ["g8f6", "h5f7"]) == "3...Nf6 4.Qxf7#"
    assert puzzles.numbered(chess.STARTING_FEN, ["e2e4", "e7e5", "g1f3"]) == "1.e4 e5 2.Nf3"
    assert puzzles.numbered(FEN, []) == ""


def test_standing_and_severity_words():
    assert [puzzles.standing(cp) for cp in (9998, 250, 100, 0, -100, -250, -9997)] == [
        "winning", "winning", "better", "about level", "worse", "losing", "lost"]  # fmt: skip
    assert (puzzles.severity(0.12), puzzles.severity(0.2), puzzles.severity(0.5)) == ("mistake", "blunder", "blunder")


def test_ideas_name_what_the_puzzle_trains():
    assert puzzles.ideas(["advantage", "fork", "middlegame", "short"]) == "a fork"
    assert puzzles.ideas(["hangingPiece", "intermezzo", "crushing"]) == "a loose piece and an in-between move"
    assert puzzles.ideas(["advantage", "oneMove", "middlegame"]) is None


# Puzzle 3 of the first QA walk (mine:185907904580:35): Qxc6 wins because of the Ne7+ fork that follows.
QXC6_FEN = "r4rk1/1Qp2pp1/p1nq3p/3N4/3P4/5N2/PPP3PP/2K4R w - - 2 18"
QXC6_BEFORE = "rn3rk1/1Qp2pp1/p2q3p/3N4/3P4/5N2/PPP3PP/2K4R b - - 1 17"


def test_missed_chance_explanation_gives_the_point_not_the_move_twice():
    event = _event(fen_before=QXC6_FEN, uci="d5c7", san="Nxc7", cp_after=-610, prev_fen=QXC6_BEFORE, prev_uci="b8c6")
    res = {"ok": True, "cp": 593, "line": ["b7c6"], "continuation": ["d6c6", "d5e7", "g8h7", "e7c6"]}
    text = puzzles.explain("missed_chance", fen=QXC6_FEN, lead_fen=QXC6_BEFORE, lead_uci="b8c6", event=event,
                           res=res, themes=["fork", "middlegame"])  # fmt: skip
    assert text == (
        "After 17...Nc6, 18.Qxc6 wins a knight. The idea is a fork. You played 18.Nxc7, and you were losing."
    )
    assert "with the line" not in text and "\u2014" not in text


def test_refute_mine_explanation_names_the_blunder_with_move_numbers():
    c = puzzles.candidates(__import__("polars").DataFrame([_event(loss=0.45)]))[1]
    res = {"ok": True, "cp": 250, "line": ["c6d4"], "continuation": []}
    text = puzzles.explain("refute_mine", fen=c.fen, lead_fen=c.fen_before_lead_in, lead_uci=c.lead_in,
                           event=c.event, res=res, themes=[])  # fmt: skip
    assert text == "Your 4.Qf3 was a blunder. Black wins with 4...Nd4. Better was 4.Qxf7#."


def test_safe_move_explanation_by_how_the_game_stood():
    c = puzzles.candidates(__import__("polars").DataFrame([_event()]))[2]
    one = {"acceptable": [["h5f7", 100.0]], "legal": 40, "best_cp": 9999, "best_line": ["h5f7"], "played_cp": 40}
    text = puzzles.explain("safe_move", fen=c.fen, lead_fen=None, lead_uci=None, event=c.event, res=one, themes=[])
    assert text == "Only 4.Qxf7# keeps your advantage (mate in 1). You played 4.Qf3, and the game was about level."
    two = {"acceptable": [["h5f7", 100.0], ["d2d3", 62.0]], "legal": 40, "best_cp": 300,
           "best_line": ["d2d3", "f6g4", "h5g4"], "played_cp": 210}  # fmt: skip
    text = puzzles.explain("safe_move", fen=c.fen, lead_fen=BEFORE, lead_uci="g8f6", event=c.event, res=two, themes=[])
    assert text == (
        "After 3...Nf6, 2 moves stand out, and 4.Qxf7# is the best. The engine goes on 4...Ng4 "
        "5.Qxg4. You played 4.Qf3, still winning, but well short of 4.Qxf7#."
    )


@pytest.mark.parametrize(
    ("best_win", "played_cp", "said"),
    [
        # They were better after their own move, so the best one is not the only one to keep an advantage.
        (79.0, 140, "4.Qxf7# is clearly the best move. You played 4.Qf3, still better, but well short of 4.Qxf7#."),
        (
            58.0,
            -20,
            "4.Qxf7# is clearly the best move. You played 4.Qf3, still about level, but well short of 4.Qxf7#.",
        ),
        # Here their move did give it away.
        (79.0, 20, "Only 4.Qxf7# keeps your advantage. You played 4.Qf3, and the game was about level."),
        (55.0, -150, "Only 4.Qxf7# keeps the balance. You played 4.Qf3, and you were worse."),
    ],
)
def test_a_move_is_not_the_only_one_to_keep_what_the_players_move_kept(best_win, played_cp, said):
    c = puzzles.candidates(__import__("polars").DataFrame([_event()]))[2]
    res = {"acceptable": [["h5f7", best_win]], "legal": 40, "played_cp": played_cp}
    assert puzzles.explain("safe_move", fen=c.fen, lead_fen=None, lead_uci=None, event=c.event, res=res,
                           themes=[]).replace(" It takes the pawn on f7.", "") == said  # fmt: skip


class FakeEngine:
    """Answers `analyse` from fixed scores per move, like a real engine restricted to `root_moves`."""

    def __init__(self, scan: dict[str, int], deep: dict[str, int]):
        self.scan, self.deep = scan, deep

    def analyse(self, board, limit, multipv=1, root_moves=None):
        table = self.scan if limit.depth == puzzles.REFINE_SCAN_DEPTH else self.deep
        moves = [m.uci() for m in root_moves] if root_moves else list(table)
        ranked = sorted(moves, key=lambda u: -table[u])[:multipv]
        return [{"score": chess.engine.PovScore(chess.engine.Cp(table[u]), board.turn),
                 "pv": [chess.Move.from_uci(u)]} for u in ranked]  # fmt: skip


def test_refine_safe_accepts_moves_the_deeper_search_puts_level():
    # Black to move, as in the QA walk's set 2 puzzle 7: Be7 was within 3 points of Bg7 at depth 20 but rejected.
    fen = "rn1qkb1r/pp3p2/2p1b1pp/3np1N1/2B1N2Q/3P4/PPP2PPP/R1B1K2R b KQkq - 2 11"
    board = chess.Board(fen)
    scan = {m.uci(): -300 for m in board.legal_moves} | {"f8g7": 60, "f8e7": 30, "b7b5": 40, "d5f4": -150}
    deep = dict(scan) | {"f8g7": 70, "f8e7": 55, "b7b5": 20, "d5f4": -120}
    first = {"acceptable": [["f8g7", 62.6]], "legal": 43}
    res = puzzles.refine_safe(FakeEngine(scan, deep), fen, "d5f4", first)
    assert res["ok"] and [u for u, _ in res["acceptable"]] == ["f8g7", "f8e7", "b7b5"]  # b5 is 4.6 points behind
    assert res["best_cp"] == 70 and res["played_cp"] == -120 and res["best_line"] == ["f8g7"]


def test_refine_safe_keeps_a_first_pass_move_unless_clearly_worse():
    fen = "rn1qkb1r/pp3p2/2p1b1pp/3np1N1/2B1N2Q/3P4/PPP2PPP/R1B1K2R b KQkq - 2 11"
    board = chess.Board(fen)
    scan = {m.uci(): -300 for m in board.legal_moves} | {"f8g7": 60, "b7b5": 55, "d5f4": -150}
    first = {"acceptable": [["f8g7", 62.0], ["b7b5", 61.0]], "legal": 43}
    near = puzzles.refine_safe(FakeEngine(scan, dict(scan) | {"b7b5": 0}), fen, "d5f4", first)  # 6.3 points behind
    far = puzzles.refine_safe(FakeEngine(scan, dict(scan) | {"b7b5": -60}), fen, "d5f4", first)  # 12.6 behind
    assert [u for u, _ in near["acceptable"]] == ["f8g7", "b7b5"]
    assert [u for u, _ in far["acceptable"]] == ["f8g7"]


def test_refine_safe_drops_a_puzzle_whose_played_move_was_fine_at_depth_18():
    fen = "rn1qkb1r/pp3p2/2p1b1pp/3np1N1/2B1N2Q/3P4/PPP2PPP/R1B1K2R b KQkq - 2 11"
    board = chess.Board(fen)
    scan = {m.uci(): -300 for m in board.legal_moves} | {"f8g7": 60, "d5f4": -150}
    res = puzzles.refine_safe(FakeEngine(scan, dict(scan) | {"d5f4": 20}), fen, "d5f4", {"acceptable": [["f8g7", 62]]})
    assert not res["ok"] and res["reason"] == "played_not_bad_at_depth_18"
    safe_c = puzzles.candidates(__import__("polars").DataFrame([_event()]))[2]
    assert puzzles.rejection(safe_c, {"ok": True, "acceptable": [["a", 1]], "legal": 40} | res) == res["reason"]


def test_refine_tactic_records_the_line_after_the_solution():
    deep = {"d6c6": 0}

    class Engine:
        def analyse(self, board, limit, multipv=1, root_moves=None):
            assert limit.depth == puzzles.REFINE_DEPTH
            return {"score": chess.engine.PovScore(chess.engine.Cp(-580), board.turn),
                    "pv": [chess.Move.from_uci(u) for u in ("d6c6", "d5e7", "g8h7", "e7c6")]}  # fmt: skip

    assert deep
    res = puzzles.refine_tactic(Engine(), QXC6_FEN, {"line": ["b7c6"]})
    assert res == {"ok": True, "reason": "", "continuation": ["d6c6", "d5e7", "g8h7", "e7c6"]}
    assert puzzles.refine_tactic(Engine(), FEN, {"line": ["h5f7"]})["continuation"] == []  # mate: nothing follows


def test_short_tactic_is_tagged_with_the_engine_follow_up():
    event = _event(fen_before=QXC6_FEN, uci="d5c7", san="Nxc7", cp_after=-610, prev_fen=QXC6_BEFORE, prev_uci="b8c6",
                   prev_san="Nc6", phase="middlegame")  # fmt: skip
    c = puzzles.candidates(__import__("polars").DataFrame([event]))[0]
    res = {"ok": True, "cp": 593, "line": ["b7c6"], "continuation": ["d6c6", "d5e7", "g8h7", "e7c6"]}
    p = catalog.mine_to_api(puzzles.build(c, res, GAME, None), {})
    assert "fork" in p["themes"] and "oneMove" in p["themes"]  # the idea, and the length of the solution itself
    assert "sacrifice" not in p["themes"]  # the follow-up only adds motifs, not how the line looks
    assert validate.problems(p) == []


def test_library_explanation_says_what_the_line_does_without_repeating_the_app():
    p = catalog.library_to_api(LIB_ROW)
    assert p["explanation"] == "After 17...Kd7, 18.Be6+ mates in 2."
    row = LIB_ROW | {"themes": ["equality", "pin", "endgame", "short"]}
    assert catalog.library_to_api(row)["explanation"] == "After 17...Kd7, 18.Be6+ saves the game. The idea is a pin."
    row = LIB_ROW | {"themes": ["crushing", "hangingPiece", "intermezzo", "middlegame"]}
    text = catalog.library_to_api(row)["explanation"]
    assert text == "After 17...Kd7, 18.Be6+ wins. The idea is a loose piece and an in-between move."
    assert "rated" not in text and "crushing" not in text


def test_a_long_mate_is_counted_move_by_move():
    """Lichess puts every mate of five moves or more under mateIn5, and this one takes six."""
    row = LIB_ROW | {
        "fen": "8/8/p6p/1p1p1p2/1P1P1P1k/7P/7K/8 b - - 1 46",
        "moves": ["h6h5", "h2g2", "a6a5", "b4a5", "b5b4", "a5a6", "b4b3", "a6a7", "b3b2", "a7a8q", "b2b1q", "a8d8"],
        "themes": ["endgame", "mate", "mateIn5", "pawnEndgame"],
    }
    assert catalog.library_to_api(row)["explanation"] == "After 46...h5, 47.Kg2 mates in 6."


def test_library_explanation_names_what_is_won():
    # Black's king steps away from the rook, and White takes it for nothing.
    start = "8/8/8/8/3r4/4k3/8/3RK3 b - - 0 1"
    text = catalog.library_explanation(start, "e3e4", "8/8/8/8/3rk3/8/8/3RK3 w - - 1 2", ["d1d4", "e4d4"], [])
    assert text == "After 1...Ke4, 2.Rxd4+ wins."  # an even trade in the end, so nothing is named
    fen = "3r2k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1"
    text = catalog.library_explanation(fen, "h7h6", "3r2k1/5pp1/7p/8/8/8/5PPP/3R2K1 w - - 0 2", ["d1d8"],
                                       ["hangingPiece", "defensiveMove"])  # fmt: skip
    assert text == "After 1...h6, 2.Rxd8+ wins. The idea is a loose piece."  # still a check, so not counted
    fen = "3r2k1/5p2/6pp/8/8/8/5PPP/3R2K1 b - - 0 1"
    after = "3r4/5pk1/6pp/8/8/8/5PPP/3R2K1 w - - 1 2"
    assert catalog.library_explanation(fen, "g8g7", after, ["d1d8"], []) == "After 1...Kg7, 2.Rxd8 wins a rook."


def test_library_explanation_counts_only_what_happens_in_the_puzzle():
    # The bishop took a pawn before the puzzle began, and the player never saw it there.
    before = "r5k1/5ppp/3b4/4P3/8/7P/5PP1/4R1K1 b - - 0 1"
    fen = "r5k1/5ppp/8/4b3/8/7P/5PP1/4R1K1 w - - 0 2"
    text = catalog.library_explanation(before, "d6e5", fen, ["e1e5"], [])
    assert text == "After 1...Bxe5, 2.Rxe5 wins a bishop."
    # A bishop that took a bishop is only taken back, whatever the count says from there.
    text = catalog.library_explanation(before.replace("P3/8/7P", "B3/8/7P"), "d6e5", fen, ["e1e5"], [])
    assert text == "After 1...Bxe5, 2.Rxe5 wins."


def test_a_strong_player_is_told_which_moves_are_the_only_ones():
    """Everybody takes the queen. What makes it hard are the two quiet moves after it."""
    fen, line = "8/6pk/7p/p2q4/8/1Q4P1/P5PK/8 b - - 1 38", ["d5b3", "a2b3", "h7g6", "g3g4", "g6f6"]
    assert catalog.only_moves(fen, line, ["crushing"]) == "39...Kg6 and 40...Kf6 are the only moves that win."
    assert catalog.only_moves(fen, line[:3], ["equality"]) == "39...Kg6 is the only move that holds."
    assert catalog.only_moves(fen, line, ["mateIn3"]) == "" == catalog.only_moves(fen, line[:1], [])
    before = "8/6pk/7p/p2q4/8/8/P2Q2PP/6K1 w - - 0 1"
    assert catalog.only_moves(before, ["g1h1"], []) == ""  # said already: "1.Kh1 wins"
    row = LIB_ROW | {"themes": ["crushing"]}
    plain, strong = (catalog.library_to_api(row, strong=s)["explanation"] for s in (False, True))
    assert strong.startswith(plain)


def test_a_safe_move_explanation_says_what_the_move_is_for_and_what_the_other_one_cost():
    # Black has just taken a knight on c3. Taking back is right, and moving the b-pawn lets the piece go.
    before = "rnbqk1nr/1p3ppp/p3p3/b1ppP3/3P4/P1N2N2/1PPB1PPP/R2QKB1R b KQkq - 0 7"
    fen = "rnbqk1nr/1p3ppp/p3p3/2ppP3/3P4/P1b2N2/1PPB1PPP/R2QKB1R w KQkq - 0 8"
    event = _event(fen_before=fen, uci="b2b4", san="b4", my_color="white")
    res = {"acceptable": [["d2c3", 59.0]], "best_cp": 100, "best_line": ["d2c3", "g8e7"], "played_cp": -620,
           "played_pv": ["c3a1", "d1a1"]}  # fmt: skip
    text = puzzles.explain("safe_move", fen=fen, lead_fen=before, lead_uci="a5c3", event=event, res=res, themes=[])
    assert "8.Bxc3 keeps the balance. It takes back on c3. You played 8.b4, which let them win" in text
    assert "The engine goes on" not in text


def test_what_was_gone_before_the_move_is_not_what_it_let_them_win():
    """ "18...Rb8, which let them win a queen": 17...Qxd1+ had traded the queens, and 18.Bxd1 only took back."""
    before = "2r1k2r/5ppp/p3Pn2/1pp1b3/2p5/P1N1P2P/1P2BPP1/1R1qK2R w Kk - 0 18"
    fen = "2r1k2r/5ppp/p3Pn2/1pp1b3/2p5/P1N1P2P/1P3PP1/1R1BK2R b Kk - 0 18"
    event = _event(fen_before=fen, uci="c8b8", san="Rb8", my_color="black")
    res = {"acceptable": [["e5c3", 70.3], ["f7e6", 70.22]], "best_cp": 234, "best_line": ["e5c3", "b2c3", "f7e6"],
           "played_cp": 70, "played_pv": ["e6f7", "e8f7", "d1f3", "e5c3", "b2c3", "h8d8", "e1e2", "d8d3"]}  # fmt: skip
    text = puzzles.explain("safe_move", fen=fen, lead_fen=before, lead_uci="e2d1", event=event, res=res, themes=[])
    assert text.endswith("It takes the knight on c3. You played 18...Rb8, still better, but well short of 18...Bxc3+.")
    assert "let them win" not in text

    def lost(before: str, lead: str, *line: str) -> str | None:
        board = chess.Board(before)
        board.push_uci(lead)
        return puzzles._gain(board.fen(), list(line), not board.turn, (before, lead))

    # A pawn that the king has taken for good, and then one more that the move lets go.
    assert lost("1R6/1p1P3K/3kr2p/1P4p1/8/7P/6P1/8 b - - 1 49", "d6d7", "g2g4", "d7c7", "b8f8", "c7d6") is None
    before = "r1b1kb1r/ppppqppp/2n2n2/4p3/3PP3/N2B1N2/PPP2PPP/R1BQ1RK1 b kq - 6 7"
    line = ["c2c3", "d4c3", "e4e5", "c3b2", "c1b2", "f6d5", "d3e4", "d5f4", "a3c4", "f4e6"]
    assert lost(before, "e5d4", *line) == "a pawn"
    # Black gave the queen for a bishop, and the pawn on g5 is all that can still be had for it.
    before = "r5r1/1p2kp1p/p7/3pPpq1/7P/P7/1PP4P/R4R1K w - - 0 28"
    assert lost(before, "h4g5", "a8c8", "f1f5", "c8c2", "f5f6") is None
    # The knight on d7 could be taken back, and 15...Ng4 lets it go.
    assert lost("4k3/3b4/5n2/4N3/8/8/6P1/4K3 w - - 0 15", "e5d7", "f6g4", "d7c5", "e8e7", "e1e2") == "a bishop"


def test_a_promoted_pawn_is_a_new_queen_and_not_one_that_was_won():
    start = chess.Board("8/P6k/8/8/8/2n5/1P6/K7 w - - 0 1")
    line = ["a7a8q", "h7g7", "b2c3", "g7f7", "a8b8"]
    end = start.copy()
    for uci in line:
        end.push_uci(uci)
    made = exchange.new_pieces(start, line, chess.WHITE)
    assert made == [chess.QUEEN]
    assert exchange.haul(start, end, chess.WHITE, made) == "a knight and a new queen"
    # One that is taken straight away is only a pawn lost.
    taken = chess.Board("1r6/P6k/8/8/8/8/8/K7 w - - 0 1")
    assert exchange.new_pieces(taken, ["a7a8q", "b8a8"], chess.WHITE) == []


def test_a_pawn_that_opens_the_king_says_so():
    fen = "r2q1r1k/1pp3pp/3bB3/p2p4/3PnB2/P4QP1/1PP2P1P/R4RK1 b - - 0 18"
    line = ["d6f4", "g3f4", "d8d6", "f3h3", "f8f4", "e6g4"]
    assert puzzles._purpose(fen, line, None) == "wins a pawn and opens the g-file in front of their king"


def test_a_win_the_score_does_not_bear_out_is_not_claimed():
    fen = "4k3/8/8/3b4/8/2N5/8/4K3 w - - 0 1"
    line = ["c3d5", "e8d7", "e1e2"]
    assert puzzles._purpose(fen, line, None, 400) == "wins a bishop"
    assert puzzles._purpose(fen, line, None, 50) == "takes the bishop on d5"


def test_a_position_stockfish_fails_on_is_left_for_the_next_run(data_dir, monkeypatch, capsys):
    import polars as pl

    events = pl.DataFrame([_event(game_id="1"), _event(game_id="2", event_id="2:7")])
    (data_dir / "parquet").mkdir()
    events.write_parquet(data_dir / "parquet" / "events.parquet")
    pl.DataFrame([GAME | {"game_id": g} for g in "12"]).write_parquet(data_dir / "parquet" / "games.parquet")
    searched = []
    monkeypatch.setattr(puzzles, "candidates", lambda e, real=puzzles.candidates: real(e)[::3])  # the missed chances
    monkeypatch.setattr(puzzles, "check_tactic", lambda *_: {"ok": True, "reason": "", "cp": 9999, "second_cp": 0,
                                                             "line": ["h5f7"]})  # fmt: skip

    def refine(engine, fen, first):
        searched.append(fen)
        if len(searched) == 1:
            raise stockfish.EngineFailedError(stockfish.TOO_SLOW)
        return {"ok": True, "reason": "", "continuation": []}

    monkeypatch.setattr(puzzles, "refine_tactic", refine)
    df, kept, rejected = puzzles.compute(1)
    assert df.height == 1 and sum(kept.values()) == 1 and rejected == {("missed_chance", puzzles.LEFT): 1}
    df, _, rejected = puzzles.compute(1)
    assert df.height == 2 and not rejected and len(searched) == 3  # only the one that was left


def test_half_a_trade_is_not_said_to_win_a_pawn():
    # 6...exd4 takes a pawn and 8.cxd4 takes one back, so castling wins nothing, and Stockfish has Black behind.
    fen = "r1bqk2r/pppp1ppp/2nb1n2/4p3/2BPP3/5N2/PPP2PPP/RNBQ1RK1 b kq - 2 5"
    event = _event(fen_before=fen, uci="e5d4", san="exd4", my_color="black")
    res = {"acceptable": [["e8g8", 41.79], ["h7h6", 38.95]], "best_cp": -90, "played_cp": -223,
           "best_line": ["e8g8", "c2c3", "e5d4", "f1e1", "f8e8", "c3d4"]}  # fmt: skip
    assert puzzles.explain("safe_move", fen=fen, lead_fen=None, lead_uci=None, event=event, res=res, themes=[]) == (
        "2 moves keep the balance, and 5...O-O is the best. The engine goes on 6.c3 exd4 7.Re1 Re8 8.cxd4. "
        "You played 5...exd4, and you were losing."
    )
    # When Stockfish's score agrees that Black comes out a pawn ahead, it is said.
    assert puzzles._purpose(fen, res["best_line"], None, 10) == "wins a pawn"
    # The Berlin Defence: the knight takes on e4, and the pawn on e5 falls for it.
    fen = "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"
    line = ["g8f6", "e1g1", "f6e4", "f1e1", "e4d6", "b5f1"]
    assert puzzles._purpose(fen, line, None, -38) == "attacks the pawn on e4"
    # Won later as well, and here it stays won: 43.e6 and 44.exd7 cost Black a rook for two pawns.
    fen = "1r6/1pkPR3/7p/1P2P1p1/8/7P/5KP1/3r4 w - - 3 42"
    line = ["e7e8", "b8d8", "e5e6", "d1d7", "e6d7", "c7d7"]
    assert puzzles._purpose(fen, line, None, -30) == "wins a rook for two pawns"


def test_a_loss_that_the_score_does_not_bear_out_is_not_told():
    # 4...Bg4: far along Stockfish's line a rook goes, and it puts the move at less than two pawns behind.
    fen = "rnbqkb1r/ppp2ppp/5n2/3Pp3/5P2/2N5/PPPP2PP/R1BQKBNR b KQkq - 0 4"
    event = _event(fen_before=fen, uci="c8g4", san="Bg4", my_color="black")
    line = "f1e2 g4e2 d1e2 f6d5 e2b5 c7c6 b5b7 f8c5 b7a8 d5c3 b2c3 d8b6 g1f3 e5e4 f3d4"
    res = {"acceptable": [["f6d5", 53.13], ["e5e4", 51.47], ["e5f4", 51.47]], "best_cp": 34, "played_cp": -168,
           "best_line": ["f6d5", "g1f3", "e5f4", "c3d5", "d8d5", "d2d4"],
           "played_pv": line.split()}  # fmt: skip
    text = puzzles.explain("safe_move", fen=fen, lead_fen=None, lead_uci=None, event=event, res=res, themes=[])
    assert text.endswith("You played 4...Bg4, and you were worse.")
    # The same line with a score that agrees is told as it goes.
    assert "which let them win a rook" in puzzles.explain(
        "safe_move", fen=fen, lead_fen=None, lead_uci=None, event=event, res=res | {"played_cp": -500}, themes=[]
    )


def test_a_tactic_is_not_said_to_win_more_than_its_score_has():
    # The same long line as an answer to 4...Bg4: a rook in the count, and a score of two pawns.
    fen = "rn1qkb1r/ppp2ppp/5n2/3Pp3/5Pb1/2N5/PPPP2PP/R1BQKBNR w KQkq - 1 5"
    before = "rnbqkb1r/ppp2ppp/5n2/3Pp3/5P2/2N5/PPPP2PP/R1BQKBNR b KQkq - 0 4"
    event = _event(fen_before=before, uci="c8g4", san="Bg4", my_color="black", best_uci="f6d5", loss=0.15)
    line = "f1e2 g4e2 d1e2 f6d5 e2b5 c7c6 b5b7 f8c5 b7a8 d5c3 b2c3 d8b6 g1f3 e5e4 f3d4"
    moves = line.split()
    res = {"ok": True, "cp": 220, "line": moves[:1], "continuation": moves[1:]}
    text = puzzles.explain("refute_mine", fen=fen, lead_fen=before, lead_uci="c8g4", event=event, res=res, themes=[])
    assert "White wins with 5.Be2." in text and "rook" not in text
