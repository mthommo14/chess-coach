"""The PGN that the coach gives is written by code (`coach/pgn.py`), and every chess program can read it."""

import io

import chess
import chess.pgn
import pytest

from chess_coach import config
from chess_coach.coach import pgn, tools
from tests import world

START = "d4 Nf6 c4 e6 Nf3 b5"


def read(text: str) -> chess.pgn.Game:
    game = chess.pgn.read_game(io.StringIO(text))
    assert game is not None and game.errors == []
    return game


def line(moves: str, **more) -> dict:
    return {"moves": moves.split(), **more}


def test_a_side_line_stands_beside_the_move_it_is_played_in_place_of(stockfish):
    """The coach wrote "( 4. c5 ..." after 12...Nc6, and every program threw the line away."""
    comments = [{"move": "4.cxb5", "text": "wins a {pawn}"}]
    text, ends = pgn.write({"lines": [
        line(f"{START} cxb5 a6 e3", comments=comments), line(f"{START} c5"), line("e3", instead_of="4.cxb5"),
    ]})  # fmt: skip
    game = read(text)
    fourth = game.end().parent.parent.parent
    assert [v.san() for v in fourth.variations] == ["cxb5", "c5", "e3"]
    assert fourth.variations[0].comment == "wins a (pawn)"
    assert all("Stockfish at depth" in v.end().comment for v in fourth.variations)
    assert [e.partition(":")[0] for e in ends] == ["1.d4 to 5.e3", "1.d4 to 4.c5", "4.e3 to 4.e3"]
    assert max(map(len, text.splitlines())) <= pgn.WIDTH


def test_lines_are_carried_on_to_the_move_that_was_asked_for(stockfish):
    game = read(pgn.write({"lines": [line(START), line("e4")], "to_move": 6})[0])
    for one in game.variations:
        assert one.end().board().fullmove_number == 7 and one.end().board().turn == chess.WHITE


def test_a_line_beside_a_game_of_the_player(built, stockfish):
    text, _ = pgn.write({"game_id": "1", "lines": [line("c5", instead_of="1...e5")]})
    game = read(text)
    assert [n.san() for n in game.mainline()] == ["e4", "e5"]
    assert game.end().parent.variations[1].san() == "c5"


def test_a_line_from_a_position(stockfish):
    text, _ = pgn.write({"fen": world.FEN, "title": 'A "mate"', "lines": [line("Qxf7#")]})
    game = read(text)
    assert game.board().fen() == world.FEN and game.headers["Event"] == "A 'mate'"
    assert game.end().comment == ""  # it is mate, and there is no score to give


@pytest.mark.parametrize(
    ("args", "says"),
    [
        ({}, "at least one line"),
        ({"fen": "nonsense", "lines": [line("e4")]}, "Not a valid FEN"),
        ({"lines": [line("e4 e5 Ke3")]}, "Ke3 is not legal"),
        ({"lines": [line("e4 e5"), line("d4", instead_of="7.d4")]}, "7.d4 is not in the main line"),
        ({"lines": [line("d4", instead_of="1.e4"), line("e4 e5")]}, "no main line yet"),
        ({"lines": [line("e4 e5", comments=[{"move": "2.Nf3", "text": "x"}])]}, "2.Nf3 is not in that line"),
    ],
)
def test_what_does_not_fit_is_told(stockfish, args, says):
    with pytest.raises(pgn.PgnError, match=says):
        pgn.write(args)


def test_the_app_puts_it_under_the_answer_and_a_text_chat_copies_it(stockfish):
    spec = next(s for s in tools.SPECS if s.name == "write_pgn")
    args = {"lines": [line("e4 e5")]}
    shown, ok = tools.run(spec, args, None, board=True)
    copied, _ = tools.run(spec, args, None, board=False)
    assert ok and shown["under"]["text"] == f"```pgn\n{copied['pgn']}\n```" and "pgn" not in shown
    assert config.time_zone() and "Do not write it out" in shown["next"]
