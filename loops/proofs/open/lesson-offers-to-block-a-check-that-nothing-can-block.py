"""The lesson "Check, checkmate and stalemate" is one of the first that somebody who has never played gets. Its first
board has a white king on e1 and a white bishop on c3, and a black rook gives check from e5. Under it stands "You can
move the king away, put something in between, or take the rook." The bishop reaches none of the squares e2, e3 and e4,
so nothing can be put in between: the only moves are four steps of the king and Bxe5. Somebody who tries it finds that
no move does it. The words are in engine/src/chess_coach/knowledge/first-steps/7-check-and-mate.md."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("encyclopedia/first-steps/7-check-and-mate")
    player.presses("Teach me this")
    player.waits(2)
    player.presses("Walk through it together")
    player.waits(4)
    player.must_read("The black rook attacks your king: you are in check")
    board = chess.Board(player.position())
    between = [
        move
        for move in board.legal_moves
        if board.piece_type_at(move.from_square) != chess.KING and not board.is_capture(move)
    ]
    said = "put something in between" in player.in_sight()
    player.must(between or not said, "The lesson says that a check can be blocked where no piece can step in between.")
