"""A game between two sides, with scripted answers in place of the models."""

import asyncio
import json
import re

import chess
import pytest

from chess_coach import aigame, analyse, classify, steps
from chess_coach.coach import board, tools

SAVED = "2026-12-22-opus-5-5-vs-opus-5-6"  # of 120 moves, both sides together
FOOLS_MATE = {"White": ["f3", "g4"], "Black": ["e5", "Qh4#"]}


def script(*moves: str):
    left = list(moves)
    seen: list[str] = []

    async def ask(prompt: str) -> dict:
        seen.append(prompt)
        return {"move": left.pop(0), "said": "A plan \u2014 of sorts."}

    return ask, seen


class Scripted:
    """A side that plays the moves it was given, and then fails."""

    def __init__(self, moves: list[str]):
        self.left, self.closed = list(moves), False

    async def choose(self, board: chess.Board) -> aigame.Choice:
        if not self.left:
            raise aigame.SideFailedError("Opus did not answer.")
        return aigame.Choice(board.parse_san(self.left.pop(0)), "A plan.")

    async def close(self) -> None:
        self.closed = True


def play_on(game: dict, turns: dict[str, list[str]], save=lambda game: None) -> list[Scripted]:
    seated = []

    def seat(side, color, effort):
        seated.append(Scripted(turns["White" if color else "Black"]))
        return seated[-1]

    asyncio.run(aigame.play_on(game, save, seat))
    return seated


def test_a_move_that_is_not_legal_is_asked_for_again():
    ask, seen = script("Ke4", "e4")
    choice = asyncio.run(aigame.choose(ask, chess.Board()))
    assert choice.move == chess.Move.from_uci("e2e4") and choice.refused == ("Ke4",) and "\u2014" not in choice.said
    assert '"Ke4" is not in the list' in seen[1] and "Legal moves: " in seen[0]


@pytest.mark.parametrize("passed", ["--", "Z0", "0000", "@@@@"])
def test_a_pass_is_not_a_move(passed):
    in_check = chess.Board("4k3/8/8/8/7q/8/8/4K2R w K - 0 1")
    ask, seen = script(passed, "Kd1")
    choice = asyncio.run(aigame.choose(ask, in_check))
    assert choice.move == chess.Move.from_uci("e1d1") and choice.refused == (passed,)
    assert f'"{passed}" is not in the list' in seen[1]

    class Passing(Scripted):
        async def choose(self, board):
            return await aigame.choose(script(passed, passed, passed)[0], board)

    game = aigame.new("g", "claude-a", "claude-b", start=in_check)
    asyncio.run(aigame.play_on(game, lambda game: None, lambda *_: Passing([])))
    assert game["moves"] == [] and (game["result"], game["ended_by"]) == ("0-1", "no legal move given")


def test_a_model_is_told_only_what_is_on_the_board():
    board = chess.Board("4k3/8/8/8/8/8/4P3/4K3 b - - 0 1")
    board.push_san("Ke7")
    prompt = aigame.turn_prompt(board)
    assert "Moves so far: 1...Ke7" in prompt and "Legal moves: " in prompt
    assert not any(word in prompt.lower() for word in ("stockfish", "centipawn", "eval", "best move"))


def test_a_side_that_never_names_a_legal_move_loses(monkeypatch):
    ask, _ = script("x", "y", "z")

    class Muddled(Scripted):
        async def choose(self, board):
            return await aigame.choose(ask, board)

    game = aigame.new("g", "claude-a", "claude-b")
    asyncio.run(aigame.play_on(game, lambda game: None, lambda *_: Muddled([])))
    assert (game["result"], game["ended_by"], game["gave_up"]) == ("0-1", "no legal move given", ["x", "y", "z"])


def test_a_game_is_played_to_mate_and_saved_after_every_move():
    game, saved = aigame.new("g", "claude-a", "claude-b"), []
    seated = play_on(game, FOOLS_MATE, lambda game: saved.append(len(game["moves"])))
    assert game["result"] == "0-1" and game["ended_by"] == "checkmate" and saved == [1, 2, 3, 4, 4]
    assert [m["san"] for m in game["moves"]] == ["f3", "e5", "g4", "Qh4#"] and all(one.closed for one in seated)


def test_a_game_that_was_cut_off_carries_on():
    game = aigame.new("g", "claude-a", "claude-b")
    with pytest.raises(aigame.SideFailedError):
        play_on(game, {"White": ["f3"], "Black": ["e5"]})
    assert len(game["moves"]) == 2 and game["result"] is None
    play_on(game, {"White": ["g4"], "Black": ["Qh4#"]})
    assert game["result"] == "0-1"


def test_a_game_waits_for_the_player():
    game = aigame.new("g", "claude-a", aigame.YOU)
    play_on(game, {"White": ["e4"]})
    assert game["result"] is None and len(game["moves"]) == 1


def test_the_limits_end_a_game_and_count_only_its_own_moves():
    game = aigame.new("g", "claude-a", "claude-b", max_moves=1)
    play_on(game, FOOLS_MATE)
    assert (game["result"], game["ended_by"], len(game["moves"])) == ("*", "stopped at the move limit", 2)
    longer = aigame.new("h", "claude-a", "claude-b", max_moves=1, origin={"id": "g", "ply": 2}, moves=game["moves"])
    assert aigame.ending(longer, aigame.board_of(longer)) is None
    slow = aigame.new("i", "claude-a", "claude-b", max_minutes=1)
    aigame.add_move(slow, chess.Board(), aigame.Choice(chess.Move.from_uci("e2e4")), 61.0)
    assert aigame.ending(slow, aigame.board_of(slow)) == ("*", "stopped at the time limit")


def test_a_repetition_ends_a_game_when_it_has_happened_and_not_before():
    start = chess.Board("6k1/8/6K1/8/8/8/8/2Q5 b - - 0 1")
    shuffle = {"White": ["Qb1", "Qc1", "Qb1"], "Black": ["Kh8", "Kg8", "Kh8", "Kg8"]}
    for last, end in (("Qb8#", ("1-0", "checkmate")), ("Qc1", ("1/2-1/2", "threefold repetition"))):
        game = aigame.new("g", "claude-a", "claude-b", start=start)
        play_on(game, shuffle | {"White": [*shuffle["White"], last]})
        assert (game["result"], game["ended_by"]) == end and len(game["moves"]) == 8


def test_a_side_that_thinks_past_the_games_time_is_stopped(monkeypatch):
    class Slow(Scripted):
        async def choose(self, board):
            await asyncio.sleep(5)

    game = aigame.new("g", "claude-a", "claude-b")
    monkeypatch.setattr(aigame, "seconds_left", lambda game: 0.05)
    asyncio.run(aigame.play_on(game, lambda game: None, lambda *_: Slow([])))
    assert game["ended_by"] == "stopped at the time limit"
    monkeypatch.setattr(aigame, "seconds_left", lambda game: 100)
    monkeypatch.setattr(aigame, "ONE_MOVE_SECONDS", 0.05)
    game = aigame.new("g", "claude-a", "claude-b")
    with pytest.raises(aigame.SideFailedError, match="too long"):
        asyncio.run(aigame.play_on(game, lambda game: None, lambda *_: Slow([])))


def test_stockfish_takes_a_side_at_a_step(monkeypatch):
    asked = []
    monkeypatch.setattr(steps, "reply", lambda b, level: asked.append(level) or next(iter(b.legal_moves)))
    game = aigame.new("g", "stockfish-2", "stockfish-5", max_moves=1)
    asyncio.run(aigame.play_on(game, lambda game: None))
    assert asked == [2, 5] and [m["said"] for m in game["moves"]] == ["", ""]


def reviewed(monkeypatch, game: dict, scores: list[int]) -> dict:
    """The game with its review, where Stockfish gives each position the score that is next."""
    left = iter(scores)
    monkeypatch.setattr(analyse, "evaluate", lambda engine, b, depth: (next(left), None, list(b.legal_moves)[:1]))
    monkeypatch.setattr(analyse.triage, "endings", lambda rows, deep: set())
    aigame.review(game, None)
    return game


def test_nobody_watching_is_called_you(monkeypatch):
    game = aigame.new("g", "claude-opus-5-5", "claude-opus-5-6", "low")
    play_on(game, FOOLS_MATE)
    reviewed(monkeypatch, game, [30, -120, -60, -10_000, -10_000])
    said = [m["comment"] for m in game["moves"]]
    assert all(said) and "White" in " ".join(said)
    assert not [text for text in said if re.search(r"\b(you|your|they|them|their)\b", text, re.I)]


def test_a_game_that_was_lost_from_its_start_has_no_turning_point(monkeypatch):
    game = aigame.new("g", "claude-opus-5-5", "claude-opus-5-6", "low",
                      start=chess.Board("8/8/8/8/8/5k2/3q4/6K1 w - - 0 1"))  # fmt: skip
    play_on(game, {"White": ["Kh1"], "Black": ["Qg2#"]})
    assert game["result"] == "0-1"
    reviewed(monkeypatch, game, [-10_000, -10_000, -10_000])
    assert game["analysis"]["start_cp"] == -10_000 and aigame.turning_ply(game) is None


def test_a_file_that_cannot_be_read_is_left_out(data_dir, caplog):
    """A power cut can leave one. It stopped the whole list, and the server from starting."""
    good = aigame.new("good", "claude-opus-5-5", "claude-opus-5-6", "low")
    aigame.write(aigame.live_folder() / "good.json", good)
    whole = (aigame.live_folder() / "good.json").read_text(encoding="utf-8")
    (aigame.live_folder() / "cut.json").write_text(whole[: len(whole) // 2], encoding="utf-8")
    (aigame.live_folder() / "other.json").write_text("[]", encoding="utf-8")
    assert aigame.kept("cut") is None and aigame.kept("other") is None
    ids = [game["id"] for game in aigame.all_kept()]
    assert "good" in ids and not {"cut", "other"} & set(ids)
    assert "cut.json" in caplog.text


def test_every_name_can_be_read():
    names = {one["id"]: one["name"] for one in aigame.sides()}
    assert names["claude-opus-5-6"] == "Opus 5.6" and names["stockfish-3"] == "Stockfish, step 3"
    assert names["you"] == "You" and len(names) == len(aigame.MODELS) + len(steps.LEVELS) + 1


def test_the_games_in_the_repository_are_whole_and_legal(data_dir):
    games = [aigame.find(path.stem) for path in aigame.FOLDER.glob("*.json")]
    assert len(games) >= 4
    for game in games:
        board = aigame.board_of(game)
        assert len(board.move_stack) == len(game["moves"]) and game["result"] and game["analysis"]
        assert all(m["label"] in aigame.LABELS for m in game["moves"])
        if game["ended_by"] == "checkmate":
            assert board.is_checkmate() and board.result() == game["result"]


def test_an_older_file_has_todays_accuracy_and_is_left_alone(data_dir):
    path = aigame.FOLDER / f"{SAVED}.json"
    before = path.read_bytes()
    kept = json.loads(before)["white"]["accuracy"]
    assert kept == 95.6  # the plain average, as every file from before today's rule has it
    game = aigame.find(SAVED)
    assert game["white"]["accuracy"] == 88.7 and path.read_bytes() == before
    again = aigame.live_folder() / "again.json"
    aigame.write(again, game)  # and a file that has today's number keeps it
    assert aigame.read(again) == game


def test_a_side_is_as_accurate_as_the_same_moves_are_in_a_report(monkeypatch):
    """The file of a game keeps less of a move than the table does. Black begins here, and Stockfish's first choice is
    the first legal move."""
    game = aigame.new("g", "claude-a", "claude-b", max_moves=2, start=chess.Board("4k3/8/8/8/8/8/4P3/4K2R b K - 0 1"))
    play_on(game, {"Black": ["Kf8", "Ke8"], "White": ["Rh7", "Rh8+"]})
    seen, look = [], analyse.analyse_game
    monkeypatch.setattr(analyse, "analyse_game", lambda *args: seen.extend(look(*args)) or seen)
    reviewed(monkeypatch, game, [300, 330, 420, 200, 180])
    report = classify.accuracies([r | {"mine": r["color"] == "w"} for r in seen])
    white, black = game["white"]["accuracy"], game["black"]["accuracy"]
    assert (white, black) == (report["accuracy"], report["opp_accuracy"]) and white != black
    assert {m["best"] == m["san"] for m in game["moves"]} == {True, False}


def test_the_turning_point_is_the_losers_costliest_move(data_dir):
    game = aigame.find("2026-12-22-opus-5-5-vs-opus-5-6")
    turn = game["moves"][aigame.turning_ply(game) - 1]
    assert (turn["san"], turn["label"]) == ("g3", "Blunder")


def test_an_id_is_never_a_path(data_dir):
    assert aigame.find("../README") is None and aigame.find("nope") is None


def test_the_coach_reads_a_game_and_the_moves_around_the_question():
    listed = tools.read_ai_game({})
    games = listed["games"]
    assert "`open` ai" in listed["to_start_one"]  # "Set up a game between Opus and Sonnet" got only "I can't"
    assert SAVED in [g["id"] for g in games] and all("line" not in g for g in games)
    whole = tools.read_ai_game({"id": SAVED})
    assert whole["result"] == "0-1" and whole["accuracy"] == {"white": 88.7, "black": 94.1}
    assert {m["label"] for m in whole["mistakes"]} == {"Mistake", "Blunder"}
    near = tools.read_ai_game({"id": SAVED, "ply": 67})["moves"]
    assert [m["ply"] for m in near] == list(range(64, 71)) and near[3]["move"] == whole["turning_point"]
    with pytest.raises(tools.ToolError):
        tools.read_ai_game({"id": "nope"})


def test_a_question_about_a_game_the_player_has_a_side_in_says_which(monkeypatch):
    game = {"id": "aigame_1", "white": {"id": "claude-haiku-5-5"}, "black": {"id": aigame.YOU}}
    monkeypatch.setattr(aigame, "find", lambda game_id: game)
    said = board._game_line({"game_id": "aigame_1", "ply": 4})
    assert "the player has Black in a game against Haiku 5.5" in said and "no side" not in said


def test_a_question_about_an_ai_game_names_it_and_its_positions():
    said = board._game_line({"game_id": SAVED, "ply": 67})
    assert "Opus 5.5 with White" in said and "ply 67" in said and "no side in it" in said
    position, side = board.game_position(SAVED, 1)
    assert position.fen() == chess.STARTING_FEN and side == "white"
    with pytest.raises(board.Refused):
        board.game_position(SAVED, 122)


def test_the_day_of_a_game_is_the_one_the_player_had(data_dir, monkeypatch):
    game = aigame.new("g", "claude-a", "claude-b") | {"started_at": "2026-12-23T16:00:00Z"}
    assert '[Date "2026.12.24"]' in aigame.pgn(game)
    monkeypatch.setenv("CHESS_COACH_TIME_ZONE", "America/New_York")
    assert '[Date "2026.12.23"]' in aigame.pgn(game)
