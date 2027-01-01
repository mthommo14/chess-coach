"""Brilliant moves: the rule on famous moves and near misses, the lists of them, the section and the explanation.

No test needs Stockfish. Where the rule asks it, the scores are the ones it gave at depth 18.
"""

import chess
import chess.engine
import duckdb
import polars as pl
import pytest
import zstandard
from fastapi.testclient import TestClient

from chess_coach import (
    api,
    brilliant,
    brilliant_games,
    brilliant_section,
    brilliant_why,
    checks,
    config,
    db,
    level,
    library,
    queries,
    schemas,
    state,
    stockfish,
    training,
)
from chess_coach.coach import tools
from chess_coach.stockfish import MATE_CP
from tests import world

OPERA = "e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5"  # Morphy, Paris 1858
LEGAL = "e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6"  # and now 5.Nxe5, Legal's mate
LASKER = "d4 e6 Nf3 f5 Nc3 Nf6 Bg5 Be7 Bxf6 Bxf6 e4 fxe4 Nxe4 b6 Ne5 O-O Bd3 Bb7 Qh5 Qe7"  # Lasker - Thomas, 1912
FISCHER = (
    "Nf3 Nf6 c4 g6 Nc3 Bg7 d4 O-O Bf4 d5 Qb3 dxc4 Qxc4 c6 e4 Nbd7 Rd1 Nb6 Qc5 Bg4 Bg5 Na4 Qa3 Nxc3 bxc3 Nxe4 Bxe7 "
    "Qb6 Bc4 Nxc3 Bc5 Rfe8+ Kf1 Be6"  # Byrne - Fischer, New York 1956
)
RUBINSTEIN = (
    "d4 d5 Nf3 e6 e3 c5 c4 Nc6 Nc3 Nf6 dxc5 Bxc5 a3 a6 b4 Bd6 Bb2 O-O Qd2 Qe7 Bd3 dxc4 Bxc4 b5 Bd3 Rd8 Qe2 Bb7 "
    "O-O Ne5 Nxe5 Bxe5 f4 Bc7 e4 Rac8 e5 Bb6+ Kh1 Ng4 Be4 Qh4 g3 Rxc3"  # Rotlewi - Rubinstein, Lodz 1907
)


def after(line: str) -> tuple[chess.Board, chess.Move]:
    """The board before the last move of `line`, with the moves that led to it, and that last move."""
    board = chess.Board()
    for san in line.split():
        board.push_san(san)
    return board, board.pop()


# ---------- what a move gives up ----------


@pytest.mark.parametrize(
    "line, kind",
    [
        (f"{LEGAL} Nxe5", "queen"),
        (f"{LASKER} Qxh7+", "queen"),
        (FISCHER, "queen"),
        (FISCHER.partition(" Qa3")[0], "quiet"),  # 11...Na4
        (RUBINSTEIN, "queen"),  # the rook can be taken as well, but the queen costs more
        ("e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 Nf3 Bb4 Bd3 O-O Bxh7+", "check"),  # the Greek gift
    ],
)
def test_famous_moves_give_something_up(line, kind):
    assert brilliant.look(*after(line))[0] == kind


@pytest.mark.parametrize(
    "line",
    [
        "e4 e5 d4 exd4 Qxd4 Nc6 Qa4 Nf6 Nc3 d5 exd5 Qe7+ Qe4 Nxe4",  # a trade of queens
        "e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#",  # checkmate: nothing can be taken any more
        "e4 d5 exd5 Qxd5",  # taken back
        "e4 d5 e5",  # nothing is attacked
        "e4 e5 f4",  # a gambit gives a pawn, and that is not enough
        OPERA,  # a knight for two pawns
    ],
)
def test_near_misses_give_nothing_up(line):
    assert brilliant.look(*after(line)) is None


def test_half_a_trade_is_not_a_sacrifice():
    # The Dragon: Black has just taken the bishop on g4. To leave that be is bad, but it offers nothing.
    board, move = after("e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 Be2 Ng4 Bxg4 Bxg4 f3")
    assert brilliant.gift(board, move) is None
    assert brilliant.gift(board, chess.Move.from_uci("d4f5")).cost == 6  # and now the queen hangs for the bishop


def test_a_pawn_that_can_still_be_taken_back_is_nothing_in_return():
    board, move = after("e4 e5 Nf3 Nc6 Bc4 Bc5 d4 exd4 c3 dxc3 Bxf7+")
    assert brilliant.gift(board, move).cost == 2  # a bishop for a pawn
    assert brilliant.gift(chess.Board(board.fen()), move) is None  # for all this one knows, the pawn on c3 is won


def led(fen: str, lead: str) -> chess.Board:
    return brilliant.set_up(fen, (fen, lead))


def test_taking_back_after_losing_the_exchange_gives_nothing_up():
    # 20.Bxf8 has won a rook for a bishop. 20...Kxf8 leaves the knight on c6 to the bishop on g2, guarded twice.
    lost = "r4rk1/ppq2p1p/2n1p1pB/8/8/6P1/PPP2PBP/R2Q2K1 w - - 0 20"
    board = led(lost, "h6f8")
    back = board.parse_san("Kxf8")
    assert brilliant.gift(board, back) is None and brilliant.describe(board.fen(), back.uci(), (lost, "h6f8")) is None
    assert library._brilliant_ones([("x0001", 1500, lost, "h6f8", "g8f8")]) == []
    assert brilliant.judge(board, back, lambda *_, **__: pytest.fail("searched")).fails == "it gives nothing up"
    aside = board.parse_san("Ne5")  # and to leave the bishop on f8 offers nothing either
    assert brilliant.gift(board, aside) is None


def test_a_piece_that_is_lost_either_way_is_not_given_up_by_taking_back():
    # Black has just taken a knight on d4. The rook that takes back leaves the piece on b1 to the rook on b8, and a
    # move that saves that piece leaves the bishop on d4.
    bishop = led("1r4k1/5p1p/5bp1/8/3N4/8/5PPP/1B1R2K1 b - - 0 30", "f6d4")
    back = bishop.parse_san("Rxd4")
    assert brilliant.gift(bishop, back) is None
    said = brilliant.judge(bishop, back, lambda *_, **__: pytest.fail("searched")).fails
    assert said == "what it leaves could not be saved anyway"
    queen = led("1r4k1/5p1p/5bp1/8/3N4/8/5PPP/1Q1R2K1 b - - 0 30", "f6d4")  # a queen is worth more than the bishop
    found = brilliant.gift(queen, queen.parse_san("Rxd4"))
    assert (found.cost, found.take.uci()) == (9, "b8b1")


def test_an_answer_to_a_check_is_not_a_choice():
    fen = "rnbqk1nr/pppp1ppp/8/4p3/1b1PP3/8/PPP2PPP/RNBQKBNR w KQkq - 1 3"
    board = chess.Board(fen)
    assert board.is_check() and all(brilliant.gift(board, move) is None for move in board.legal_moves)


def test_a_pawn_that_does_not_become_a_queen():
    # Saavedra, 1895: 6.c8=R, because 6.c8=Q Rc4+ 7.Qxc4 is stalemate.
    board, rook = chess.Board("8/2P5/8/8/3r4/8/2K5/k7 w - - 0 6"), chess.Move.from_uci("c7c8r")
    found = brilliant.describe(board.fen(), "c7c8r")
    assert (found["kind"], found["gives"], found["cost"]) == ("underpromotion", None, 4)
    assert brilliant.look(board, chess.Move.from_uci("c7c8q")) is None
    assert brilliant.look(board, rook) == ("underpromotion", found["score"])


def test_a_brilliant_move_is_described_for_the_player():
    board, move = after(f"{LEGAL} Nxe5")
    found = brilliant.describe(board.fen(), move.uci())
    assert (found["title"], found["gives"], found["square"], found["cost"]) == ("Queen sacrifice", "queen", "d1", 7)
    assert found["reasons"] == [
        "It gives no check.", "The piece that can be taken is not the one that moves.",
        "At first sight it just loses the queen.",
    ]  # fmt: skip
    quiet = brilliant.describe(after(FISCHER)[0].fen(), "g4e6")
    assert 0 < found["score"] < quiet["score"] <= 100


# ---------- what Stockfish settles ----------


def searched(**centipawns: int):
    """A search that finds these moves, best first, for the side to move."""

    def search(board: chess.Board, multipv: int, **_) -> list[dict]:
        lines = [{"pv": [chess.Move.from_uci(uci)], "score": chess.engine.PovScore(_score(cp), board.turn)}
                 for uci, cp in centipawns.items()]  # fmt: skip
        return lines[:multipv]

    return search


def _score(cp: int) -> chess.engine.Score:
    return chess.engine.Mate(MATE_CP - cp) if cp > MATE_CP - 100 else chess.engine.Cp(cp)


@pytest.mark.parametrize(
    "scores, fails",
    [
        ({"f3e5": 219, "h2h3": 105}, None),
        ({"h2h3": 219, "f3e5": 105}, "there is a better move"),
        ({"f3e5": 125, "h2h3": 105}, "another move is about as good"),
        ({"f3e5": 700, "h2h3": 500}, "the game was won without it"),
        ({"f3e5": -20, "h2h3": -300}, "it leaves you worse against the best defence"),
        ({"h2h3": 219, "d2d3": 105}, "there is a better move"),  # not even among the two best
    ],
)
def test_the_rest_of_the_rule(scores, fails):
    assert brilliant.judge(*after(f"{LEGAL} Nxe5"), searched(**scores)).fails == fails


def test_stockfish_is_not_asked_about_a_move_that_gives_nothing_up():
    verdict = brilliant.judge(*after("e4 d5 exd5 Qxd5"), lambda *_, **__: pytest.fail("searched"))
    assert verdict.fails == "it gives nothing up"


# ---------- in the puzzle library ----------

# From the Lichess puzzle database (CC0), one of each kind and one that is quiet but gives up no more than pawns.
LIBRARY = """\
RaoKN,4r1k1/p4p2/1p2q1p1/7p/5b2/1Q3B1P/PP3PP1/3R2K1 w - - 2 32,f3d5 e6e1 d1e1 e8e1,746,84,99,2624,mate mateIn2,x,,
L8b27,5r2/3b1k2/1q3p2/p3pPp1/p1BpP3/1Pr3R1/2PQ2P1/2R3K1 b - - 1 30,f7g7 g3g5 f6g5 d2g5,1014,76,98,30504,crushing,x,,
W2itj,1r4k1/p1R1Qppp/8/8/q7/Pr6/5PPP/4R2K b - - 2 29,b8f8 e7f8 g8f8 c7c8 a4e8 e1e8,1365,78,96,44028,mate mateIn3,x,,
RrcVo,rn1q1rk1/p1p1bp2/1p1pp1pQ/4Pb2/3P4/1PP5/P4P2/RNB1K1R1 b Q - 1 18,d6e5 g1h1 e7h4 h1h4 d8h4 h6h4,1301,76,95,51302,advantage,x,,
BFHlu,1r2rnk1/4bp1p/1qp1p1pQ/3n1PP1/p2P3R/P1B3NP/1PB5/2KR4 b - - 2 25,d5c3 f5f6 b6b2 c1d2 e7f6 g5f6,1500,80,95,25408,crushing,x,,
u6l18,4r1k1/p4ppp/1p6/3n4/3B2r1/P3P3/7P/1R1KN2R w - - 0 27,b1b5 g4d4 e3d4 d5c3 d1d2 c3b5,1517,74,96,49839,advantage fork,x,,
Uheec,b2k3r/2p1qp2/BpPp4/3Pn3/PP2Pp2/2N2P2/3K3P/R4Q2 w - - 0 30,f1f2 h8h2 f2h2 e5f3 d2c2 f3h2,1429,73,96,50721,advantage fork,x,,
pTMpH,rn2kbnr/ppp1pppp/1q4b1/3N4/1P4P1/5N1P/P1PPBP2/R1BQK2R b KQkq - 2 9,b6c6 e2b5 c6b5 d5c7 e8d8 c7b5,1467,75,95,40928,crushing,x,,
F0Wlq,8/8/6p1/7k/5Q2/4K1p1/5p2/8 w - - 2 69,f4g3 f2f1n e3f3 f1g3 f3g3 h5g5,1860,74,95,21652,underPromotion,x,,
IMIQO,2b3k1/6rp/p2qp2r/2NB1p2/5N2/1P2Pp2/P2Q1P1P/2RR2K1 w - - 1 28,g1h1 g7g2 d5e6 c8e6 h2h3 h6h3 f4h3 d6h2,2318,78,95,10195,mate mateIn4,x,,
"""  # noqa: E501
KINDS = {"RaoKN": "queen", "L8b27": "check", "W2itj": "queen", "BFHlu": "left", "u6l18": "exchange",
         "Uheec": "capture", "pTMpH": "quiet", "F0Wlq": "underpromotion", "IMIQO": "quiet"}  # fmt: skip
CLUB = {"W2itj", "BFHlu", "u6l18", "Uheec", "pTMpH"}


@pytest.fixture
def listed(built):
    """The small library of the other tests with the puzzles above in it, looked through for brilliant moves."""
    state.init()
    library.csv_path().write_bytes(zstandard.ZstdCompressor().compress((world.LIBRARY_CSV + LIBRARY).encode()))
    library.import_csv(force=True)
    library.index_brilliant()
    return built


def test_the_library_is_looked_through_once_for_each_import_and_rule(listed, monkeypatch):
    with library.brilliant_moves() as con:
        assert dict(con.execute("SELECT puzzle_id, kind FROM brilliant").fetchall()) == KINDS
    with monkeypatch.context() as patch:
        patch.setattr(library, "_index_into", lambda *_: pytest.fail("looked again"))
        assert library.index_brilliant()["row_count"] == "9"
    monkeypatch.setattr(brilliant, "VERSION", brilliant.VERSION + 1)
    assert library.index_brilliant()["rule"] == str(brilliant.VERSION)


def test_the_part_for_a_hosted_copy_names_the_rule_its_list_was_made_with(listed, monkeypatch):
    old = brilliant.VERSION
    monkeypatch.setattr(brilliant, "VERSION", old + 1)  # the rule has changed, and the list is still the old one
    assert library.part_for(1130)["rule"] == old  # so nothing new is published under the new number
    library.index_brilliant()
    assert library.part_for(1130)["rule"] == old + 1
    library.brilliant_db().unlink()
    assert library.part_for(1130)["rule"] is None


def test_library_puzzles_say_what_makes_them_brilliant(listed):
    found = queries.get_puzzles([f"lichess:{i}" for i in ("pTMpH", "RrcVo")])
    assert found["lichess:pTMpH"]["brilliant"]["kind"] == "quiet" and found["lichess:RrcVo"]["brilliant"] is None


def test_the_hosted_part_has_brilliant_moves_for_every_level(listed, monkeypatch):
    part = config.lichess_dir() / "part.duckdb"
    library.write_part(part, library.part_for(1130))
    part.replace(library.library_db())
    library.brilliant_db().unlink()
    monkeypatch.setattr(library, "hosted", lambda: True)
    assert {kind for kind, _, _ in library.count_brilliant()} == set(KINDS.values())
    assert library.some_brilliant("quiet", 2200, 3400, 5, [], "salt") == ["IMIQO"]


def test_a_library_that_nobody_has_looked_through_has_none(built):
    state.init()
    assert library.count_brilliant() == [] and library.brilliant_of_the_day("2026-12-23", 400, 3400) is None
    with pytest.raises(training.TrainingError, match="no brilliant move"):
        training.build(5, brilliant="any")


# ---------- in the player's games ----------


@pytest.fixture
def played(built, monkeypatch):
    """Game 1 is now Lasker - Thomas, in which the player found 11.Qxh7+, and in game 2 they played 11.O-O instead."""
    board, move = after(f"{LASKER} Qxh7+")
    before = board.copy()
    lead = before.pop()
    rows = []
    for game, uci, san, loss in (("1", "h5h7", "Qxh7+", 0.0), ("2", "e1g1", "O-O", 0.45)):
        common = {c: None for c in schemas.MOVES} | {"game_id": game, "best_uci": "h5h7", "best_san": "Qxh7+"}
        rows += [
            common | {"ply": 20, "move_no": 10, "mine": False, "color": "b", "fen_before": before.fen(), "san": "Qe7",
                      "uci": lead.uci(), "loss": 0.5, "best_uci": "g7g6", "mover_win_before": 45.0,
                      "mover_win_after": 0.0, "eval_before_cp": 30, "eval_after_cp": MATE_CP - 7, "cls": "Blunder"},
            common | {"ply": 21, "move_no": 11, "mine": True, "color": "w", "fen_before": board.fen(), "san": san,
                      "uci": uci, "loss": loss, "mover_win_before": 100.0, "mover_win_after": 100.0 - 100 * loss,
                      "eval_before_cp": MATE_CP - 7, "eval_after_cp": MATE_CP - 7 if game == "1" else 54,
                      "best_line": "Qxh7+ Kxh7 Nxf6+", "cls": "Best" if game == "1" else "Blunder"},
        ]  # fmt: skip
    pl.DataFrame(rows, schema=schemas.MOVES).write_parquet(config.moves_parquet())

    class Engine:
        def analyse(self, position, limit, multipv):
            assert limit.depth == 18 and position.move_stack  # the move before it is known
            return searched(h5h7=MATE_CP - 7, e5g4=54)(position, multipv)

        def quit(self):
            pass

    monkeypatch.setattr(checks.stockfish, "Engine", Engine)
    brilliant_games.run(1)
    db.build()
    return move


def test_brilliant_moves_played_and_missed_are_listed(played):
    assert brilliant_games.count(found=True) == brilliant_games.count(found=False) == 1
    [good], [missed] = brilliant_games.newest(True, 12), brilliant_games.newest(False, 12)
    assert (good["game"]["id"], good["san"], good["win_after"], good["lead_in"]["san"]) == ("1", "Qxh7+", 100.0, "Qe7")
    assert (missed["game"]["id"], missed["san"], missed["played"]["san"]) == ("2", "Qxh7+", "O-O")
    assert good["brilliant"]["kind"] == missed["brilliant"]["kind"] == "queen"
    assert brilliant_games.in_game("1")[21]["brilliant"] == good["brilliant"]
    assert brilliant_games.in_game("2")[21]["missed_brilliant"] == good["brilliant"]


def test_a_game_of_other_people_is_not_the_players_own(played):
    games = pl.read_parquet(config.games_parquet()).with_columns(rules=pl.lit(config.STUDY))
    games.write_parquet(config.games_parquet())
    db.build()
    assert brilliant_games.count(found=True) == 0 and brilliant_games.newest(True, 12) == []
    assert 21 in brilliant_games.in_game("1")


def test_a_move_that_an_older_rule_kept_is_not_shown_until_the_table_is_made_again(played):
    lost = "r4rk1/ppq2p1p/2n1p1pB/8/8/6P1/PPP2PBP/R2Q2K1 w - - 0 20"  # 20.Bxf8 Kxf8, which the older rule kept
    path = config.parquet_dir() / "brilliants.parquet"
    stale = {"lead_fen": lost, "lead_uci": "h6f8", "fen": led(lost, "h6f8").fen(), "uci": "g8f8"}
    pl.read_parquet(path).with_columns(**{name: pl.lit(value) for name, value in stale.items()}).write_parquet(path)
    db.build()
    assert brilliant_games.newest(True, 12) == [] and brilliant_games.count(True) == 0
    assert tools.find_brilliant_moves({})["moves"] == [] == tools.find_brilliant_moves({"which": "missed"})["moves"]
    assert brilliant_games.in_game("1") == {}


def test_a_database_from_before_there_was_such_a_list_has_none(built):
    with duckdb.connect(str(config.coach_db())) as con:
        con.execute("DROP TABLE brilliants")
    assert brilliant_games.in_game("1") == {} and brilliant_games.count(True) == 0
    assert brilliant_games.newest(True, 3) == [] == brilliant_games.puzzle_ids()


# ---------- the section ----------


@pytest.fixture
def client(listed):
    return TestClient(api.create_app())


def test_the_section_shows_kinds_levels_and_the_move_of_the_day(client):
    out = client.get("/api/brilliant").json()
    assert [k["kind"] for k in out["kinds"]] == list(brilliant.KINDS)
    assert {k["kind"]: k["count"] for k in out["kinds"]}["quiet"] == 2
    levels = {one["level"]: one for one in out["levels"]}
    assert [levels[name]["count"] for name in level.STEPS] == [1, 1, 5, 1, 1]
    assert out["level"] == "club" and out["today"]["set_id"] is None is out["today"]["result"]
    assert out["mine"] == {"found": {"count": 0, "moves": []}, "missed": {"count": 0, "moves": []},
                           "to_solve": {"count": 0, "first": None}}  # fmt: skip

    first = client.post("/api/brilliant/today").json()
    assert first == client.post("/api/brilliant/today").json() and first["count"] == 1
    assert first["title"].startswith("Brilliant move, ") and first["first_fen"] == out["today"]["fen"]
    puzzle = state.get_set_items(first["id"])[0]
    assert puzzle["id"].removeprefix("lichess:") in CLUB

    state.record_attempt(puzzle["id"], "solved", False, 1, 0, 0, first["id"])
    state.record_attempt(puzzle["id"], "solved", True, 0, 0, 0, first["id"])  # only the first try counts
    level.say("master")  # the day keeps the puzzle it started with
    out = client.get("/api/brilliant").json()
    assert (out["today"]["set_id"], out["today"]["result"]) == (first["id"], "failed")
    assert out["today"]["fen"] == first["first_fen"] and (out["tried"], out["solved_first_try"]) == (1, 0)


def test_another_good_move_on_the_brilliant_day_is_neither_right_nor_wrong(client):
    first = client.post("/api/brilliant/today").json()
    state.record_attempt(state.get_set_items(first["id"])[0]["id"], "good", False, 0, 0, 0, first["id"])
    out = client.get("/api/brilliant").json()
    assert out["today"]["result"] == "good" and (out["tried"], out["solved_first_try"]) == (0, 0)


def test_the_section_asks_the_state_no_more_for_more_puzzles_and_not_while_it_asks_the_library(
    client, visit, monkeypatch
):
    def went_wrong(puzzles: list[str]) -> None:
        with monkeypatch.context() as then:
            then.setattr(state, "now_iso", lambda: "2025-06-01T03:00:00Z")
            for puzzle in puzzles:
                state.record_attempt(f"lichess:{puzzle}", "failed", False, 1, 0, 0, None)

    one, *others = sorted(CLUB)
    went_wrong([one])
    with_one = visit(client, "/api/brilliant")
    went_wrong(others)
    assert training.coming_back()["due"] == len(CLUB)
    assert visit(client, "/api/brilliant") == with_one
    client.post("/api/brilliant/today")
    visit(client, "/api/brilliant")


def test_without_the_library_there_is_no_move_of_the_day(client):
    library.brilliant_db().unlink()
    assert client.get("/api/brilliant").json()["today"] is None
    answer = client.post("/api/brilliant/today")
    assert answer.status_code == 503 and answer.json()["error"]["code"] == "unavailable"


def test_a_brilliant_set_has_the_kind_and_level_that_were_asked_for(client):
    out = client.post("/api/training-sets", json={"brilliant": "any", "level": "club", "count": 10}).json()
    puzzles = state.get_set_items(out["id"])
    assert {p["id"].removeprefix("lichess:") for p in puzzles} == CLUB and out["title"] == "Brilliant moves"
    hardness = [p["rating"] + 2 * p["brilliant"]["score"] for p in puzzles]
    assert hardness == sorted(hardness)
    out = client.post("/api/training-sets", json={"brilliant": "quiet", "level": "master"}).json()
    assert [p["id"] for p in state.get_set_items(out["id"])] == ["lichess:IMIQO"]
    assert out["title"] == "Quiet sacrifice"
    for bad in ({"brilliant": "quiet", "theme": "fork"}, {"brilliant": "loud"}, {"level": "expert"},
                {"brilliant": "underpromotion", "level": "new"}):  # fmt: skip
        assert client.post("/api/training-sets", json=bad).status_code == 400


def test_the_players_own_missed_brilliant_moves_come_first_when_asked_for(played):
    state.init()
    path = config.parquet_dir() / "puzzles.parquet"
    row = pl.read_parquet(path).row(0, named=True) | {
        "id": "mine:2:21:missed_chance", "game_id": "2", "fen": after(f"{LASKER} Qxh7+")[0].fen(), "lead_in": None,
        "fen_before_lead_in": None, "played_uci": None, "solution": [{"uci": "h5h7", "san": "Qxh7+"}],
    }  # fmt: skip
    pl.DataFrame([row], schema=schemas.PUZZLES).write_parquet(path)
    db.build()
    assert brilliant_games.puzzle_ids("queen") == ["mine:2:21:missed_chance"] and not brilliant_games.puzzle_ids("left")
    [puzzle] = training.pick(training.Wish(3, brilliant="any", source="mine"))
    assert puzzle["brilliant"]["kind"] == "queen"
    assert brilliant_games.newest(False, 1)[0]["puzzle_id"] == puzzle["id"]
    page = brilliant_section.section()["mine"]["to_solve"]
    assert page == {"count": 1, "first": training.start_of(puzzle)}
    made = training.build(brilliant="any", source="mine", first=puzzle["id"])
    assert made["count"] == page["count"]  # the number on the page is the number in the set that opens
    state.record_attempt(puzzle["id"], "solved", True, 0, 0, 1, made["id"])
    assert brilliant_section.section()["mine"]["to_solve"] == {"count": 0, "first": None}


# ---------- why it works ----------


@pytest.fixture
def legal(monkeypatch):
    """Stockfish's lines after 5.Nxe5 in Legal's mate."""

    def analyse(board, limit, multipv=None, root_moves=None):
        if board.turn == chess.WHITE:
            return searched(f3e5=219, h2h3=105)(board, multipv)
        lines = {"g4d1": ("Bxd1 Bxf7+ Ke7 Nd5#", chess.engine.Mate(-2)),
                 "d6e5": ("dxe5 Qxg4 Nf6 Qe2 Bd6", chess.engine.Cp(-219))}  # fmt: skip
        out = []
        for uci, (sans, score) in lines.items():
            if chess.Move.from_uci(uci) in root_moves:
                b = board.copy()
                pv = [b.push_san(san) for san in sans.split()]
                out.append({"pv": pv, "score": chess.engine.PovScore(score, chess.BLACK)})
        return out[:multipv]

    monkeypatch.setattr(brilliant_why.engine, "analyse", analyse)
    return after(f"{LEGAL} Nxe5")[0]


def test_the_explanation_says_what_happens_when_it_is_taken_and_when_it_is_not(client, legal):
    before = legal.copy()
    lead = before.pop()
    body = {"fen": legal.fen(), "move": "Nxe5", "lead_in": lead.uci(), "fen_before_lead_in": before.fen()}
    out = client.post("/api/brilliant/why", json=body).json()
    assert out["brilliant"]["kind"] == "queen" and out["uci"] == "f3e5"
    assert out["comment"] == "Nxe5 leaves the queen on d1 to be taken, and it works whether they take it or not."
    [taken] = out["if_taken"]
    assert (taken["san"], taken["comment"]) == ("Bxd1", "If their bishop takes the queen, you mate in 2.")
    assert [m["san"] for m in taken["line"]] == ["Bxd1", "Bxf7+", "Ke7", "Nd5#"]
    assert out["if_refused"]["comment"] == "If they leave the queen alone, you win a bishop and a pawn for a knight."
    assert client.post("/api/brilliant/why", json={"fen": legal.fen(), "move": "f3e5"}).json()["uci"] == "f3e5"


def test_the_words_of_its_line_count_what_the_brilliant_move_took(client, monkeypatch):
    """A library puzzle. 25.exf6 takes a knight and leaves the queen, and a line that is counted from the position after
    it says that White has lost a rook for a bishop, when White is ahead."""

    def analyse(board, limit, multipv=None, root_moves=None):
        if board.turn == chess.WHITE:
            return searched(e5f6=300, h2h3=0)(board, multipv)
        taken = chess.Move.from_uci("d8d2") in root_moves
        sans = "Rxd2 fxe7 Rxd1 e8=Q+ Kh7 Qxf7 Qd8 Qg6+ Kh8 Kh3" if taken else "Bxf6 Qc2"
        b = board.copy()
        score = chess.engine.PovScore(chess.engine.Cp(-300), chess.BLACK)
        return [{"pv": [b.push_san(san) for san in sans.split()], "score": score}]

    monkeypatch.setattr(brilliant_why.engine, "analyse", analyse)
    fen = "3r2k1/1p2bpp1/1qp1pn1p/4P2P/p4B2/P1P2PN1/1P1Q2PK/3R4 w - - 1 25"
    [taken] = client.post("/api/brilliant/why", json={"fen": fen, "move": "exf6"}).json()["if_taken"]
    assert taken["comment"] == "If their rook takes the queen, you win material."
    assert taken["line"][-1]["san"] == "Kh3" and taken["line"][-1]["says"] == "You play your king to h3."


def test_a_move_that_is_not_brilliant_is_told_why(client, legal):
    out = client.post("/api/brilliant/why", json={"fen": legal.fen(), "move": "h3"}).json()
    assert out["comment"] == "h3 is not brilliant: it gives nothing up."
    assert (out["brilliant"], out["if_taken"], out["if_refused"]) == (None, [], None)


@pytest.mark.parametrize(
    "change",
    [{"move": "Ke5"}, {"fen": "nonsense"}, {"lead_in": "g7g6"}, {"fen": "7k/5QK1/8/8/8/8/8/8 b - - 0 1", "move": "Kh7"},
     {"lead_in": "g7g6", "fen_before_lead_in": chess.STARTING_FEN},
     {"lead_in": "g7g5", "fen_before_lead_in": "rn1qkbnr/ppp2ppp/3p4/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 3 4"}],
)  # fmt: skip
def test_a_question_that_makes_no_sense_is_refused(client, legal, change):
    answer = client.post("/api/brilliant/why", json={"fen": legal.fen(), "move": "Nxe5"} | change)
    assert answer.status_code == 400 and answer.json()["error"]["code"] == "bad_request"


def test_a_sacrifice_that_takes_long_to_see_through_is_not_called_as_good_as_another(client, monkeypatch):
    """A library puzzle. To depth 24 Stockfish finds a draw after every move, and after leaving the knight as well."""

    def analyse(board, limit, multipv=None, root_moves=None):
        deep = limit.depth >= 26
        if board.turn == chess.WHITE:
            return (searched(b3b6=578, d7f6=0) if deep else searched(d7f6=0, b3b6=0))(board, multipv)
        lines = {"c6d7": ("Kxd7 Qb7+ Kd8 Qxa8+ Kd7 Qxh8", chess.engine.Cp(-667)),
                 "c6d5": ("Kd5 Qc5+ Ke4 Qc3", chess.engine.Mate(-12) if deep else chess.engine.Cp(0))}  # fmt: skip
        [(sans, score)] = [line for uci, line in lines.items() if chess.Move.from_uci(uci) in root_moves]
        b = board.copy()
        return [{"pv": [b.push_san(san) for san in sans.split()], "score": chess.engine.PovScore(score, chess.BLACK)}]

    monkeypatch.setattr(brilliant_why.engine, "analyse", analyse)
    fen = "r6r/3N1p1p/2k1p1p1/4Pn2/5P2/pQ5K/6PP/8 w - - 6 41"
    out = client.post("/api/brilliant/why", json={"fen": fen, "move": "Qb6+"}).json()
    assert out["comment"] == "Qb6+ leaves the knight on d7 to be taken, and it works whether they take it or not."
    [taken] = out["if_taken"]
    assert taken["comment"] == "If their king takes the knight, you win two rooks for a knight."
    assert out["if_refused"]["comment"] == "If they leave the knight alone, you mate in 12."


def explained(client, monkeypatch, fen: str, move: str, cp: int, line: str, **lead: str) -> dict:
    """The explanation of a move, when Stockfish answers it with `line` and scores that `cp` for the side that gives.
    `lead` is the other side's last move, as the route takes it."""

    def analyse(board, limit, multipv=None, root_moves=None):
        if root_moves is None:
            uci = board.parse_san(move).uci()
            other = next(m.uci() for m in board.legal_moves if m.uci() != uci)
            return searched(**{uci: cp, other: cp - 800})(board, multipv)
        b = board.copy()
        first = b.parse_san(line.split()[0])
        pv = [b.push_san(san) for san in line.split()] if first in root_moves else [root_moves[0]]
        return [{"pv": pv, "score": chess.engine.PovScore(chess.engine.Cp(-cp), board.turn)}]

    monkeypatch.setattr(brilliant_why.engine, "analyse", analyse)
    return client.post("/api/brilliant/why", json={"fen": fen, "move": move} | lead).json()


def takes_back(client, monkeypatch, before: str, lead: str, move: str, line: str) -> dict:
    """The explanation of a move that follows the capture `lead`."""
    last = {"lead_in": lead, "fen_before_lead_in": before}
    return explained(client, monkeypatch, led(before, lead).fen(), move, 300, line, **last)


def test_an_answer_counts_the_trade_from_the_capture_before_the_move(client, monkeypatch):
    """The bishop has just taken a knight on c3, and the brilliant move takes it back with the queen."""
    before = "2r3k1/5ppp/8/8/1b6/2N5/1P3PPP/2R1Q1K1 b - - 0 1"
    out = takes_back(client, monkeypatch, before, "b4c3", "Qxc3", "Rxc3 Rxc3 h6 h3")
    [taken] = out["if_taken"]
    assert out["brilliant"]["cost"] == 4
    assert taken["comment"] == (
        "If their rook takes the queen, you give up 4 points in all, but your win chance is 75%."
    )
    assert [(m["san"], m["says"]) for m in taken["line"]] == [
        ("Rxc3", "They get a queen and a knight for their bishop."),
        ("Rxc3", "You get a rook and a bishop for a queen and a knight."),
        ("h6", "They play the pawn to h6."),
        ("h3", "They have won a queen and a knight for a rook and a bishop."),
    ]


FORKED = "Rxc3 Qd4+ Kg8 Qxc3 h5"  # the rook comes back


@pytest.mark.parametrize(
    "before, move, line, told",
    [
        ("2r5/5pkp/6p1/8/1b6/2N5/5PPP/2RQ2K1 b - - 0 1", "Rxc3", FORKED,
         "If their rook takes yours, you get it all back, with a win chance of 75%."),
        ("2r5/5pkp/6p1/8/1b6/2N5/5PPP/2RQ2K1 b - - 0 1", "Rxc3", "Rd8 Rd3",
         "If they leave the rook alone, you have lost nothing, with a win chance of 75%."),
        # Each side can take a pawn at every point of this one, so it never settles.
        ("2r3k1/5ppp/8/1p6/Pb6/2N5/1P3PPP/2R1Q1K1 b - - 0 1", "Qxc3", "Rxc3 Rxc3 h6 h3",
         "If their rook takes the queen, not all of it is won back at once, but your win chance is 75%."),
    ],
)  # fmt: skip
def test_a_bishop_that_has_just_taken_a_knight_is_not_won_by_taking_it_back(
    client, monkeypatch, before, move, line, told
):
    out = takes_back(client, monkeypatch, before, "b4c3", move, line)
    answer = out["if_refused"] if "leave" in told else out["if_taken"][0]
    assert answer["comment"] == told
    assert not any("You have won" in m["says"] for m in answer["line"])


def test_a_capture_on_another_square_is_no_part_of_the_trade(client, monkeypatch):
    before = "2r5/5pkp/6p1/8/1p6/N1b5/5PPP/2RQ2K1 b - - 0 1"
    answer = takes_back(client, monkeypatch, before, "b4a3", "Rxc3", FORKED)["if_taken"]
    assert answer == explained(client, monkeypatch, led(before, "b4a3").fen(), "Rxc3", 300, FORKED)["if_taken"]
    assert answer[0]["comment"] == "If their rook takes yours, you win a bishop."


def test_what_is_given_up_is_not_called_being_behind(client, monkeypatch):
    """White is ahead before the sacrifice and after it, and the line ends in a perpetual check."""
    fen = "3n2k1/5pp1/8/4r3/N4N2/6QR/q4PPP/6K1 w - - 0 1"
    taken = explained(client, monkeypatch, fen, "Rh8+", 0, "Kxh8 Qh4+ Kg8 Qxd8+ Kh7 Qh4+ Kg8")["if_taken"][0]
    told = "If their king takes the rook, you give up 2 points in all, but your win chance is 50%."
    assert taken["comment"] == told


@pytest.mark.parametrize(
    "line, told",
    [
        # The bishop comes back at once and the queen a move later, but there is a capture to come at every point.
        ("Bxc6 dxc6+ Kh8 Qxd6 Rxc6 Nxe5", "you win material"),
        ("Bxc6 dxc6+ Kh8 Qxd6", "you get it all back, with a win chance of 97%"),
        ("Bxc6 dxc6+ Kh8 Ng5 Qxd1", "not all of it is won back at once, but your win chance is 97%"),
        ("Bxc6", "nothing is won back at once, but your win chance is 97%"),
    ],
)
def test_what_is_won_back_in_a_line_that_never_settles(client, monkeypatch, line, told):
    fen = "2r3k1/pbr3bp/1p1q2p1/3Pp3/P3Pp2/5N2/BP4PP/2RQ1RK1 w - - 3 25"  # a library puzzle
    taken = explained(client, monkeypatch, fen, "Rc6", 950, line)["if_taken"][0]
    assert taken["comment"] == f"If their bishop takes the rook, {told}."


@pytest.mark.parametrize(
    "fen, move, line, told",
    [
        ("7k/8/8/8/8/7p/5q2/6RK w - - 0 1", "Rg8+", "Kxg8", "king takes the rook, it is stalemate"),
        ("8/8/8/8/8/5N2/6kp/4K3 w - - 0 1", "Nxh2", "Kxh2",
         "king takes the knight, neither side has the pieces to mate"),
    ],
)  # fmt: skip
def test_a_sacrifice_that_draws_the_game_says_so(client, monkeypatch, fen, move, line, told):
    taken = explained(client, monkeypatch, fen, move, 0, line)["if_taken"][0]
    assert taken["comment"] == f"If their {told}, and the game is drawn."


def test_a_piece_that_is_left_alone_is_not_won_back(client, monkeypatch):
    """The rooks are traded, and nobody took the one that was offered."""
    fen = "2r3k1/pbr3bp/1p1q2p1/3Pp3/P3Pp2/5N2/BP4PP/2RQ1RK1 w - - 3 25"
    refused = explained(client, monkeypatch, fen, "Rc6", 950, "Qf8 Rxc7 Rxc7")["if_refused"]
    told = "If they leave the rook alone, you have lost nothing, with a win chance of 97%."
    assert refused["comment"] == told


def test_a_stalemate_that_takes_a_few_more_moves_is_where_it_ends(client, monkeypatch):
    """The rook goes on giving itself until the king takes it."""
    line = "Kh7 Rg7+ Kh6 Rg6+ Kh5 Rg5+ Kh4 Rg4+ Kxg4"
    refused = explained(client, monkeypatch, "7k/8/8/8/8/7p/5q2/6RK w - - 0 1", "Rg8+", 0, line)["if_refused"]
    assert refused["comment"] == "If they leave the rook alone, it ends in stalemate, and the game is drawn."
    assert refused["line"][-1]["san"] == "Kxg4"


def test_an_underpromotion_says_what_a_queen_would_do(client, monkeypatch):
    fen = "8/2P5/8/8/3r4/8/2K5/k7 w - - 0 6"  # Saavedra again

    def analyse(board, limit, multipv=None, root_moves=None):
        if board.turn == chess.WHITE:
            return searched(c7c8r=MATE_CP - 12, c7c8q=0)(board, multipv)
        if root_moves is None:  # after the queen: 6...Rc4+ and stalemate
            return searched(d4c4=0)(board, 1)
        b = board.copy()
        pv = [b.push_san(san) for san in ("Ra4", "Kb3")]
        return [{"pv": pv, "score": chess.engine.PovScore(chess.engine.Mate(-12), chess.BLACK)}]

    monkeypatch.setattr(brilliant_why.engine, "analyse", analyse)
    out = client.post("/api/brilliant/why", json={"fen": fen, "move": "c8=R"}).json()
    assert out["comment"] == "c8=R makes a rook, because with a queen your win chance would be 50%."
    assert out["if_taken"] == [] and out["if_refused"]["comment"] == "Against the best answer, you mate in 12."


# ---------- the coach's tools ----------


def test_the_coach_finds_the_brilliant_moves_played_and_missed(played):
    good = tools.find_brilliant_moves({})
    [move] = good["moves"]
    assert (move["game_id"], move["ply"], move["kind"]) == ("1", 21, "Queen sacrifice")
    assert move["move"] == "11.Qxh7+, which gives up the queen"
    assert good["summary"] == "Found 1 brilliant move that you played"
    missed = tools.find_brilliant_moves({"which": "missed"})
    assert missed["moves"][0]["played_instead"] == "O-O" and "before you name it" in missed["next"]


def test_the_coach_sends_a_player_without_any_to_the_puzzles(built):
    assert "build_training_set" in tools.find_brilliant_moves({})["next"]


def test_the_coach_can_say_why_a_move_is_brilliant(built, legal):
    out = tools.explain_brilliant_move({"moves": LEGAL.split(), "move": "Nxe5"}, None)
    assert out["brilliant"] and out["if_taken"][0]["line"] == "5...Bxd1 6.Bxf7+ Ke7 7.Nd5#"
    assert out["answer"].startswith("Nxe5 leaves the queen on d1 to be taken")
    assert out["answer"].endswith("If they leave the queen alone, you win a bishop and a pawn for a knight.")
    out = tools.explain_brilliant_move({"moves": LEGAL.split(), "move": "h3"}, None)
    assert not out["brilliant"] and out["answer"] == "h3 is not brilliant: it gives nothing up."
    with pytest.raises(tools.ToolError, match="not a legal move"):
        tools.explain_brilliant_move({"moves": LEGAL.split(), "move": "Ke5"}, None)


@pytest.mark.parametrize("named", [{"game_id": "1", "ply": 21}, {"puzzle_id": "mine"}])
def test_the_coach_tells_the_rule_which_move_came_before(played, monkeypatch, named):
    asked = []
    board, _ = after(f"{LASKER} Qxh7+")
    before = board.copy()
    lead = before.pop()
    puzzle = {"fen": board.fen(), "orientation": "white", "fen_before_lead_in": before.fen(),
              "lead_in": {"uci": lead.uci(), "san": "Qe7"}}  # fmt: skip
    monkeypatch.setattr(queries, "get_puzzles", lambda ids: dict.fromkeys(ids, puzzle))

    def why(*args):
        asked.append(args)
        raise brilliant_why.WhyError("enough")

    monkeypatch.setattr(brilliant_why, "why", why)
    with pytest.raises(tools.ToolError, match="enough"):
        tools.explain_brilliant_move(named | {"move": "Qxh7+"}, None)
    assert asked == [(board.fen(), "Qxh7+", lead.uci(), before.fen())]


def test_the_coach_builds_a_brilliant_set(listed):
    state.init()
    out = tools.build_training_set({"brilliant": "quiet", "level": "master", "count": 1}, None)
    assert [p["id"] for p in state.get_set_items(out["set"]["id"])] == ["lichess:IMIQO"]


# ---------- the day, and Stockfish ----------


def test_the_day_is_the_players_own(monkeypatch):
    class Now(brilliant_section.datetime):
        @classmethod
        def now(cls, tz=None):
            return cls.fromisoformat("2026-12-24T17:30:00+00:00").astimezone(tz)

    monkeypatch.setattr(brilliant_section, "datetime", Now)
    assert brilliant_section._day() == ("2026-12-25", "Brilliant move, 25 Dec")  # in Perth, where nobody set another
    monkeypatch.setenv("CHESS_COACH_TIME_ZONE", "America/New_York")
    assert brilliant_section._day() == ("2026-12-24", "Brilliant move, 24 Dec")


def test_the_move_of_the_same_day_last_year_is_not_todays(client, monkeypatch):
    with monkeypatch.context() as then:
        then.setattr(state, "now_iso", lambda: "2025-06-01T03:00:00Z")
        old = client.post("/api/brilliant/today").json()
    new = client.post("/api/brilliant/today").json()
    assert old["title"] == new["title"] and old["id"] != new["id"]
    assert client.get("/api/brilliant").json()["today"]["set_id"] == new["id"]


def test_a_run_of_stockfish_that_gave_no_answer_is_left_for_the_next(data_dir, monkeypatch):
    class Engine:
        def quit(self):
            pass

    def broken(_):
        raise stockfish.EngineFailedError("no answer")

    config.parquet_dir().mkdir(parents=True)
    monkeypatch.setattr(checks.stockfish, "Engine", Engine)
    assert checks.run("some", 1, {"a": lambda _: {"n": 1}, "b": broken}, 1) == {"a": {"n": 1}}
    assert checks.run("some", 1, {"a": broken, "b": lambda _: {"n": 2}}, 1) == {"a": {"n": 1}, "b": {"n": 2}}
    assert checks.run("some", 2, {"a": lambda _: {"n": 3}}, 1) == {"a": {"n": 3}}  # another rule, another answer
