"""A puzzle from the player's game against sparring_partner_16 says "You played 18...Rb8, which let them win a queen".
Black has no queen on that board: 17...Qxd1+ traded the queens, and 18.Bxd1 only took back. Stockfish gives White a
pawn after 18...Rb8. The puzzle from the game against sparring_partner_23 says the same of a knight, "14.Qf3, which
let them win a knight", where 13...gxf6 had only taken back. The count in _gain in puzzles.py begins before the move
that led to the position, so the second half of a trade is counted as something won."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    puzzle = player.puzzle("mine:900000116:36:safe_move")
    said = puzzle and "win a queen" in puzzle["explanation"]
    queens = puzzle and chess.Board(puzzle["fen"]).pieces(chess.QUEEN, chess.BLACK)
    player.must(queens or not said, "The puzzle says that they won a queen, and the player had none.")
