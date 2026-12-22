"""The adapter must tag exactly as upstream does; these cases are copied from the tagger's own test.py."""

import logging
import sys

import pytest

from chess_coach import tagger


def _tags(fen, line):
    moves = line.split()
    return tagger.tag(fen, moves, 999999998)


@pytest.mark.parametrize(
    ("fen", "line", "theme", "expected"),
    [
        (
            "r4rk1/pp3pp1/7p/b2Pn3/4N3/6RQ/P4PPP/q1B1R1K1 b - - 8 26",
            "a5e1 g3g7 g8g7 h3h6 g7g8 e4f6",
            "attraction",
            True,
        ),
        ("r1b2rk1/pppp1ppp/2n5/3Q2B1/2B5/2P2N2/P1q3PP/4RK1R b - - 1 14", "d7d6 d5f7 f8f7 e1e8", "sacrifice", True),
        ("3qr1k1/R4pbp/2p3p1/1p1p4/1P3Q2/2P1P3/3B2P1/7K b - - 0 33", "d8b8 f4f7 g8h8 f7g7", "sacrifice", False),
        ("3rk3/1RRn4/3r1p2/3pp3/8/2P1B3/5KP1/8 b - - 3 33", "d8b8 c7d7 d6d7 b7b8", "capturingDefender", True),
        ("1R6/1P4p1/8/6k1/4K3/1r4pP/8/8 w - - 0 39", "h3h4 g5g4", "defensiveMove", True),
    ],
)
def test_upstream_cases(fen, line, theme, expected):
    assert (theme in _tags(fen, line)) is expected


def test_mate_and_length_tags():
    # Scholar's mate: lead-in Nf6?? then Qxf7#.
    fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3"
    tags = tagger.tag(fen, ["g8f6", "h5f7"], tagger.MATE_CP)
    assert "mateIn1" in tags and "mate" in tags and "oneMove" in tags
    assert "oneMove" not in tagger.tag_line(fen, "g8f6", ["h5f7"], tagger.MATE_CP, drop_length_tags=True)


def test_tag_line_trims_to_solver_move_and_swallows_bad_lines():
    fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3"
    assert "mateIn1" in tagger.tag_line(fen, "g8f6", ["h5f7", "e8e7"], tagger.MATE_CP)
    assert tagger.tag_line(fen, "g8f6", [], 0) == []
    assert tagger.tag_line(fen, "g8f6", ["a1a8"], 0) == []  # illegal: swallowed


def test_rejects_bad_input():
    with pytest.raises(ValueError, match="even"):
        tagger.tag("8/8/8/8/8/8/8/K6k w - - 0 1", ["a1a2"], 0)


def test_loading_leaves_no_trace():
    root = logging.getLogger()
    before = list(root.handlers)
    tagger._load.cache_clear()
    tagger._load()
    assert not {"model", "util", "cook"} & set(sys.modules)
    assert root.handlers == before
