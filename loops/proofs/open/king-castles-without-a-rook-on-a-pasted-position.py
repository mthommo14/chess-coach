"""Somebody pastes a position with two kings and a pawn. Its FEN says "KQkq", which is easily left there from another
position, although there is no rook on the board. The king can then be put from e1 to g1, and the scoresheet writes 1.
O-O: a castling that the rules do not know. The page "Set up a position" asks for a king and a rook at home before it
allows castling (possible in setup.ts), and pasteBoard in actions.ts takes the FEN as it is."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.presses("Add a game or a position")
    player.presses("Paste a game or a position")
    player.must_read("or one position (FEN)")
    player.types("4k3/8/8/8/8/8/4P3/4K3 w KQkq - 0 1")
    player.presses("Put it on the board")
    player.waits(2)
    if player.position().startswith("4k3/8/8/8/8/8/4P3/4K3 w"):
        player.moves("e1g1")
        player.waits(1)
    castled = any("castles" in name for name in player.names())
    player.must(not castled, "The king castles on a board that has no rook.")
