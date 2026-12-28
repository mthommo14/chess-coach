"""The note about the double check has a board with a move to find. Two moves of the knight give the double check there,
and both are mate: Nf6 and Nd6. The page takes only Nf6. Whoever plays Nd6 mates and reads "Not that one. Try another
move.", and the knight goes back. The note knows one move (`best Nf6#` in tactics/double-check.md), and `noteTry` in
subjects.ts holds the player's move against that one alone. In the note about Evans against Reshevsky 49.Qh8+ is
refused in the same way, and Stockfish says 0.00 of it as of 49.Qg8+."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("encyclopedia/tactics/double-check")
    player.must_read("A move to find")
    board = chess.Board(player.position())
    player.moves("e4d6")
    player.waits(2)
    board.push_uci("e4d6")
    refused = "Not that one" in player.in_sight() or not chess.Board(player.position()).is_checkmate()
    player.must(not (refused and board.is_checkmate()), "The note says of a checkmate that it is not the move.")
