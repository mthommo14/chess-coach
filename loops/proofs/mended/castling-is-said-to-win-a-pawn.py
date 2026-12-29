"""The puzzle from the player's last game says of 5...O-O "It wins a pawn". Castling takes nothing there: after 6.c3 Be7
7.dxe5 Nxe4 both sides have lost one, and Stockfish has the player behind (-1.0). The player learns a false reason."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    puzzle = player.puzzle("mine:900000124:10:safe_move")
    won = puzzle and player.oversold(puzzle["fen"], puzzle["acceptable"][0]["uci"], puzzle["explanation"])
    player.must(not won, "The words of this puzzle say that a move wins what it does not win.")
