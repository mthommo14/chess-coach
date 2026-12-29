"""The lesson "Free or guarded?" asks which of two things the queen can take for nothing.
On its second board, after Qxa7, it says "Nothing guarded the knight. A rook guards the bishop." A rook on d8 does
not reach a bishop on e7: it is the bishop that guards the rook. No other piece guards the bishop either, and the
queen on d4 could not have taken it. The words and the board are in path.json, at the step free-or-guarded. A new
player learns there what "guarded" means."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("you")
    player.presses("New to chess")
    player.opens("lessons")
    player.presses("Free or guarded?")
    player.presses("Try it without help")
    player.waits(2)
    player.moves("d2a2")
    player.waits(2)
    player.presses("Go on")
    player.waits(2)
    fen = player.position()
    bishops = [chess.square_name(square) for square in chess.Board(fen).pieces(chess.BISHOP, chess.BLACK)]
    player.moves("d4a7")
    player.waits(2)
    player.must_read("Nothing guarded the knight")
    said = "A rook guards the bishop" in player.words()
    guarded = [square for square in bishops if player.guarded(fen, square)]
    player.must(guarded or not said, "The lesson says that a rook guards the bishop, and nothing guards it.")
