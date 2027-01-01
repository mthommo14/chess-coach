"""Why a move is good or bad, with the real Stockfish, as the coach asks for it."""

import re
import threading
from concurrent.futures import ThreadPoolExecutor

import chess
import pytest

from chess_coach import db, level, review, state
from chess_coach.coach import board, engine, explain, facts, proof, ready, tools, typed
from chess_coach.coach.sse import Translator
from tests import world
from tests.chat_fakes import tool_call

# White's queen can take a pawn that a knight guards.
HANGS = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"


@pytest.fixture(autouse=True)
def fresh_memory():
    board.forget_all()
    yield
    board.forget_all()


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


def known(fen: str) -> str:
    board.remember("s1", [chess.Board(fen)])
    return fen


def seat(color: chess.Color) -> None:
    board.sit("s1", color, None)


def test_a_bad_move_comes_with_what_it_loses(built):
    seat(chess.WHITE)
    out = explain.explain_move({"fen": known(HANGS), "move": "Qxe5+"}, "s1", show=True)
    assert out["move"] == "3.Qxe5+" and out["by"] == "White, you" and out["label"] == "Blunder"
    assert out["win_chance_after"] < out["win_chance_before"] - 20
    assert out["verdict"].startswith("Blunder. 3.Qxe5+ takes your win chance from ") and "they are" in out["verdict"]
    stays = f"your win chance stays at {out['win_chance_before']}% with {out['better']['move']}"
    assert out["better"]["win_chance"] == stays
    assert out["what_follows"][:2] == [
        "3.Qxe5+: your queen takes their pawn on e5, check", "3...Nxe5: their knight takes your queen on e5"
    ]  # fmt: skip
    assert out["count"].startswith(
        "In all, they win a queen for a pawn. Before it, the points are level; at the end, you are 8"
    )
    assert "you are 8 points behind" in out["at_the_end"]
    assert out["how_it_ends"].startswith("The line stops here, ")
    assert re.match(r"You have \d%, and they are winning: .* points behind", out["who_is_better"])
    assert out["better"]["move"] != out["move"] and out["better"]["what_follows"]


def test_the_same_move_is_told_the_other_way_round_to_the_other_side(built):
    seat(chess.BLACK)
    out = explain.explain_move({"fen": known(HANGS), "move": "Qxe5+"}, "s1")
    assert out["by"] == "White, the opponent" and "their win chance" in out["verdict"]
    assert out["what_follows"][1] == "3...Nxe5: your knight takes their queen on e5"
    assert out["count"].startswith("In all, you win a queen for a pawn.")
    assert "your knight" in out["why"].lower() or "you win" in out["why"].lower() or "you " in out["why"].lower()


def test_nobody_is_called_you_when_the_side_is_not_known(built):
    out = explain.explain_move({"fen": known(HANGS), "move": "Qxe5+"}, "s1")
    assert out["by"] == "White" and out["what_follows"][1] == "3...Nxe5: Black's knight takes White's queen on e5"
    assert "you" not in " ".join([out["verdict"], out["why"], out["count"], *out["what_follows"]]).lower().split()


def test_the_line_on_the_board_is_the_one_in_the_words(built):
    seat(chess.WHITE)
    out = explain.explain_move({"fen": known(HANGS), "move": "h5e5"}, "s1", show=True)
    event = out["board"]
    assert event == state.get_board_event(event["id"])
    assert event["kind"] == "line" and event["fen"] == HANGS and event["orientation"] == "white"
    assert len(event["moves"]) == len(out["what_follows"])
    assert event["moves"][1]["note"] == "Their knight takes your queen on e5."
    assert event["arrows"] == [{"from": "h5", "to": "e5", "tone": "bad"}]
    assert event["caption"].startswith("3.Qxe5+ is a blunder. It lets them win")
    # The answer is for the coach to give or keep: nothing on the board names it.
    assert out["better"]["move"] not in event["caption"]
    b = chess.Board(HANGS)
    for m in event["moves"]:
        assert b.san(chess.Move.from_uci(m["uci"])) == m["san"]
        b.push_uci(m["uci"])
    assert board.is_known("s1", b)


def test_a_line_is_told_only_as_far_as_it_makes_its_point(built):
    fen = known(HANGS)
    short = explain.explain_move({"fen": fen, "move": "Qxe5+"}, "s1")["what_follows"]
    long = explain.explain_move({"fen": fen, "move": "Qxe5+", "ahead": explain.MAX_AHEAD}, "s1")["what_follows"]
    assert explain.SHORTEST <= len(short) < len(long) and long[: len(short)] == short


def test_a_line_stops_where_the_count_means_something():
    # Black takes a pawn and White takes back: counted after the first capture, White would be a pawn behind.
    start = chess.Board("4k3/8/8/3p4/4P3/8/8/3QK3 w - - 0 1")
    ucis = ["e1e2", "d5e4", "d1d4", "e8e7"]
    told = explain._told(start, ucis, asked=False)
    assert told != ucis[:2]


def test_the_better_move_stays_out_while_they_are_still_looking(built):
    board.sit("s1", chess.WHITE, chess.Board(world.FEN))
    out = explain.explain_move({"fen": known(world.FEN), "move": "Qxe5+"}, "s1", show=True)
    assert out["better"].startswith("Kept back")
    assert "Qxf7" not in str({k: v for k, v in out.items() if k != "better"})


def test_a_good_move_is_not_talked_down(built):
    seat(chess.WHITE)
    out = explain.explain_move({"fen": known(world.FEN), "move": "Qxf7#"}, "s1", show=True)
    assert out["label"] == "Best" and "better" not in out and out["win_chance_after"] == 100
    assert out["what_follows"] == ["4.Qxf7#: your queen takes their pawn on f7, checkmate"]
    assert out["how_it_ends"] == out["who_is_better"] == "In checkmate."
    assert out["board"]["arrows"][0]["tone"] == "good"


def test_every_mate_is_the_best_move(built):
    fen = known("6k1/5ppp/8/8/8/8/5PPP/3RR1K1 w - - 0 1")  # both rooks mate on the back rank
    for move in ("Rd8", "Re8"):
        out = explain.explain_move({"fen": fen, "move": move}, "s1")
        assert out["label"] == "Best" and "better" not in out


def test_a_player_with_black_is_told_from_blacks_side(built):
    # 1.e4 e5 2.Qh5 Ke7: the king walks into Qxe5 mate.
    seat(chess.BLACK)
    fen = known("rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2")
    out = explain.explain_move({"fen": fen, "move": "Ke7"}, "s1", show=True)
    assert out["by"] == "Black, you" and out["label"] == "Blunder" and out["win_chance_after"] == 0
    assert out["what_follows"][-1] == "3.Qxe5#: their queen takes your pawn on e5, checkmate"
    assert out["board"]["orientation"] == "black"
    assert out["board"]["moves"][-1]["note"] == "Their queen takes your pawn on e5, checkmate."


def test_a_move_that_is_not_there_is_refused_and_not_guessed(built):
    spec = next(s for s in tools.specs("app") if s.name == "explain_move")
    out, ok = tools.call(spec, {"fen": known(HANGS), "move": "Nd5"}, "s1")
    assert not ok and "Nd5 is not legal" in out["error"] and "White is to move" in out["error"]
    out, ok = tools.call(spec, {"fen": "8/8/8/8/8/2k5/8/K6R w - - 0 1", "move": "Rh3+"}, "s1")
    assert not ok and "did not come from" in out["error"]


def test_only_the_app_gets_a_board(built):
    app, mcp = (next(s for s in tools.specs(w) if s.name == "explain_move") for w in ("app", "mcp"))
    args = {"fen": known(HANGS), "move": "Qxe5+", "ahead": 1}
    assert "board" in tools.call(app, args, "s1")[0]
    assert "board" not in tools.call(mcp, args, "s1")[0]
    assert len(tools.tool_names()) == len(set(tools.tool_names()))


def test_the_stream_sends_its_board_to_the_app():
    event = {"id": "board_1", "kind": "line", "fen": HANGS}
    tr = Translator()
    out = [e for m in tool_call("t1", "explain_move", {"board": event, "summary": "x"}) for e in tr.feed(m)]
    assert [name for name, _ in out] == ["tool_start", "tool_end", "board"]


def test_a_line_that_stops_before_the_mate_says_so():
    b = chess.Board("6k1/8/8/8/8/8/8/RR4K1 w - - 0 1")
    you = facts.Voice(chess.WHITE)
    assert "the mate comes later" in explain._end(b, explain.MATE_CP - 3, you)
    assert "mate" not in explain._end(b, 900, you) and "you are winning" in explain._end(b, 900, you)


def test_the_board_stops_where_the_move_has_cost_what_it_costs(built):
    event = explain.explain_move({"fen": known(HANGS), "move": "Qxe5+"}, "s1", show=True)["board"]
    assert event["point"] == 2  # the queen is taken on the reply; the rest is there to step through


def test_the_coach_quotes_the_numbers_of_the_review(built):
    with db.connect() as con:
        cur = con.execute("SELECT * FROM moves ORDER BY ply LIMIT 1")
        row = dict(zip([c[0] for c in cur.description], cur.fetchone(), strict=True))
    out = explain.explain_move({"game_id": row["game_id"], "ply": row["ply"], "move": row["san"]}, "s1")
    assert out["win_chance_before"] == round(row["mover_win_before"])
    assert out["win_chance_after"] == round(row["mover_win_after"])
    assert out["label"] == row["cls"]


def test_the_coach_says_the_label_that_the_board_shows(built):
    world.a_miss_and_a_great_move()
    for game in ("1", "2"):  # the same moves: one game has labels of its own, and the other only the bands
        moves = review.review(game)["moves"]
        assert [move["label"] for move in moves] == (["Miss", "Great"] if game == "1" else ["Inaccuracy", "Best"])
        for shown in moves:
            out = explain.explain_move({"game_id": game, "ply": shown["ply"], "move": shown["san"]}, "s1")
            assert out["label"] == shown["label"]
            assert out.get("close_call") == shown["close_call"]
    miss = explain.explain_move({"game_id": "1", "ply": 1, "move": "f3"}, "s1", show=True)
    assert miss["label"] == "Miss" and miss["close_call"] == "A close call between Miss and Mistake."
    assert "e4 was better" in miss["answer"]
    great = explain.explain_move({"game_id": "1", "ply": 2, "move": "e5"}, "s1", show=True)
    assert great["label"] == "Great" and "great move" in great["answer"]
    assert [told["board"]["arrows"][0]["tone"] for told in (miss, great)] == ["bad", "good"]
    texts = [tools._game_text(review.review(game)["moves"]) for game in ("1", "2")]
    assert texts == ["1.f3 (miss) e5!", "1.f3?! e5"]
    # A move that was not played has no label in the review, so it has the one that its loss gives it.
    assert explain.explain_move({"game_id": "1", "ply": 1, "move": "e4"}, "s1")["label"] == "Best"


def test_a_bad_label_on_the_best_move_comes_with_what_the_review_says_it_cost(built):
    world.a_best_move_that_is_a_mistake()
    shown = review.review("1")["moves"][0]
    assert (shown["label"], shown["comment"]) == ("Mistake", "Your win chance went from 63% to 53%.")
    out = explain.explain_move({"game_id": "1", "ply": 1, "move": "Bb5", "ahead": 1}, "s1")
    assert out["label"] == "Mistake" and "better" not in out
    assert out["verdict"].startswith("Mistake. 3.Bb5 takes your win chance from 63% to 53%: ")
    assert (out["win_chance_before"], out["win_chance_after"]) == (63, 53)
    assert "before it; now " in out["answer"] and "still" not in out["answer"]
    assert out["what_follows"][1].startswith("3...Nf6")  # the line that the review plays out


@pytest.mark.parametrize("by", ["game", "position"])
def test_the_best_move_of_a_position_is_not_told_as_the_mistake_that_the_game_made_of_it(built, by):
    world.a_best_move_that_is_a_mistake()
    fen = review.review("1")["moves"][0]["fen_before"]
    where = {"game_id": "1", "ply": 1} if by == "game" else {"fen": known(fen)}
    out = explain.explain_move(where | {"move": explain.BEST, "ahead": 1}, "s1")
    assert out["label"] == "Best" and "better" not in out and "next_time" not in out
    assert (out["win_chance_before"], out["win_chance_after"]) == (63, 63)
    assert ready.answer("what is the best move here?", [out]).startswith("3.Bb5 is the best move.")
    assert ready.answer("who is better here?", [out]) == out["who_is_better"]


def test_nor_as_the_great_move_that_the_game_made_of_it(built):
    world.a_miss_and_a_great_move()
    where = {"game_id": "1", "ply": 2, "ahead": 1}
    assert explain.explain_move(where | {"move": "e5"}, "s1")["label"] == "Great"
    out = explain.explain_move(where | {"move": explain.BEST}, "s1")
    assert out["label"] == "Best" and out["verdict"].startswith("Best. ")
    assert ready.answer("what is the best move here?", [out]).startswith("1...e5 is their best move")


def test_a_move_with_nothing_to_say_about_it_has_its_label(built):
    world.a_miss_and_a_great_move()
    you = facts.Voice(chess.WHITE)
    told = facts.Told(move="1.f3", label="Miss", mover=chess.WHITE, fine=False, why=None,
                      before="about level", after="a little worse", lead=(0, 0), follows=[])  # fmt: skip
    assert facts.reason(told, you).startswith("1.f3 is a miss")


def test_a_note_is_written_to_the_player(built):
    with pytest.raises(tools.ToolError, match='as "you"'):
        tools.remember({"kind": "goal", "text": "Wants to reach 1300. Feels he loses good games."})


def test_a_position_the_player_pasted_is_theirs(built):
    """Over MCP the server never sees the message, so the first question about a pasted position was refused."""
    assert explain.explain_move({"fen": HANGS, "move": "Qxe5+"}, "s1")["label"] == "Blunder"
    board.forget_all()
    typed.describe(f"White to move here: {HANGS}\nwhat about Qxe5?", "s1", check=False)
    assert board.is_known("s1", chess.Board(HANGS))


def test_what_a_quiet_move_wins_soon():
    """The knight goes round to a pawn that nothing guards."""
    start = chess.Board("6k1/6pp/8/1p6/8/8/6PP/3N2K1 w - - 0 1")
    assert explain._soon_wins(start, ["d1c3", "g8f7", "c3b5", "f7e6"]) == "if 1...Kf7, 2.Nxb5 wins a pawn"
    start = chess.Board("6k1/6pp/8/1p6/8/8/6PP/N5K1 w - - 0 1")
    line = ["a1c2", "g8f7", "c2d4", "f7f6", "d4b5"]
    assert explain._soon_wins(start, line) == "it gets to 3.Nxb5, which wins a pawn"
    assert explain._soon_wins(start, line[:4]) is None
    start = chess.Board("7k/P7/8/8/8/8/6pp/K7 w - - 0 1")  # a pawn that becomes a queen has taken none
    assert explain._soon_wins(start, ["a1b1", "h8g7", "a7a8q"]) == "if 1...Kg7, 2.a8=Q wins a new queen"


def test_a_strong_player_reads_the_chance_before_the_word_for_it(built):
    level.say("master")
    seat(chess.WHITE)
    out = explain.explain_move({"fen": known(HANGS), "move": "Qxe5+"}, "s1")
    before, now = out["win_chance_before"], out["win_chance_after"]
    assert out["verdict"] == f"Blunder. 3.Qxe5+ takes your win chance from {before}% to {now}%: they are winning."
    assert out["who_is_better"].startswith(f"You have {now}%, and they are winning")
    assert f"You had {before}%, about level, before it; now you have {now}%, and they are winning" in out["answer"]
    spec = next(s for s in tools.specs("app") if s.name == "analyse_position")
    lines = tools.call(spec, {"fen": HANGS}, "s1", board=True)[0]["lines"]
    assert all(re.fullmatch(r"\d+% for White: (it is about level|\w+ is [a-z ]+)", line["eval"]) for line in lines)


@pytest.mark.parametrize("who", ["new", "club", "master"])
def test_the_coach_is_given_no_score_in_pawns(built, who):
    """What it has never read it cannot repeat."""
    level.say(who)
    seat(chess.BLACK)
    fen = known(HANGS)
    asked = {
        "explain_move": {"fen": fen, "move": "Qxe5+"}, "analyse_position": {"fen": fen},
        "show_position": {"fen": fen, "caption": "A queen in danger"},
        "show_line": {"fen": fen, "line": ["Qxe5+", "Nxe5"], "caption": "Taking on e5"},
        "write_pgn": {"lines": [{"moves": ["e4", "e5"]}]},
    }  # fmt: skip
    for name, args in asked.items():
        spec = next(s for s in tools.specs("app") if s.name == name)
        told, ok = tools.run(spec, args, "s1", board=True)
        assert ok, told
        assert not proof.IN_PAWNS.search(str(told)) and "%" in str(told), name


def test_the_board_plays_the_move_they_asked_about_also_when_it_only_misses_another(built):
    # 6.Nb3 loses nothing by itself: 6.a4 would have won the knight on b5. That is told, and a press away (`offers.py`).
    seat(chess.WHITE)
    moves = ["d4", "Nc6", "Bd2", "Nxd4", "Nh3", "e6", "Be3", "Nb5", "Nd2", "Bd6"]
    out = explain.explain_move({"moves": moves, "move": "Nb3"}, "s1", show=True)
    event = out["board"]
    assert out["why"].startswith("Misses a way to win a knight") and out["better"]["move"] == "6.a4"
    assert event["moves"][0]["san"] == "Nb3" and len(event["moves"]) == len(out["what_follows"]) > 1
    assert event["arrows"] == [{"from": "d2", "to": "b3", "tone": "bad"}]
    assert "It misses a way to win a knight" in event["caption"] and "a4" not in event["caption"]
    assert event["point"] is None  # nothing is won or lost in it, so it plays to its end


def test_a_question_about_the_position_gets_the_best_move_there(built):
    out = explain.explain_move({"fen": known(HANGS), "move": explain.BEST, "ahead": 2}, "s1", show=True)
    assert out["label"] == "Best" and "better" not in out
    same = explain.explain_move({"fen": HANGS, "move": out["board"]["moves"][0]["san"], "ahead": 2}, "s1")
    assert same["what_follows"] == out["what_follows"] and same["who_is_better"] == out["who_is_better"]
    board.sit("s1", chess.WHITE, solving=chess.Board(HANGS))
    with pytest.raises(board.Refused, match="still looking for the move"):
        explain.explain_move({"fen": HANGS, "move": explain.BEST}, "s1")


def test_a_search_that_is_going_on_is_waited_for_and_not_begun_again(monkeypatch, somebody_waits):
    began, go, asked = threading.Event(), threading.Event(), []

    def slow(b, limit):
        asked.append(b.fen())
        began.set()
        assert go.wait(60)
        if len(asked) == 1:
            raise RuntimeError("no luck")
        return {"depth": limit.depth}

    monkeypatch.setattr(engine, "analyse", slow)
    explain._searched.cache_clear()
    b = chess.Board(HANGS)
    with ThreadPoolExecutor(2) as pool:
        first = pool.submit(explain._search, b, 18)
        assert began.wait(60)
        second = pool.submit(explain._search, b, 18)
        assert somebody_waits.wait(60)
        go.set()
        assert isinstance(first.exception(), RuntimeError) and isinstance(second.exception(), RuntimeError)
    assert explain._search(b, 18) == explain._search(b, 18) == {"depth": 18}  # what went wrong is not kept
    assert asked == [HANGS, HANGS]
    explain._searched.cache_clear()
