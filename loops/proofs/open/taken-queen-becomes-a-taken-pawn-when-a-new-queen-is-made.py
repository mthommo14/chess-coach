"""The queens are off, and later a pawn becomes a new one. From then on the scoresheet shows the wrong pieces beside the
other side's name: here Black "has taken a queen" and nothing else, and one move later, when White has a new queen, it
"has taken a pawn". No white pawn was ever taken, and the queen that was is gone from the row. takenBy in sides.ts
compares how many of each piece there were with how many there are, so the new queen hides the old one and its pawn
counts as taken. It means to do the opposite ("A pawn that became a queen was not taken") and only gets it right while
the old queen is still there. The moves of the game say what was taken."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.presses("Add a game or a position")
    player.presses("Paste a game or a position")
    player.types("1. d4 e5 2. dxe5 d6 3. exd6 Nc6 4. dxc7 Qxd1+ 5. Kxd1 Bd7 6. c8=Q+")
    player.presses("Put it on the board")
    player.presses("5... bishop d7")
    player.must_read("Black has taken a queen 1 d4 e5")
    player.presses("6. pawn c8, becomes a queen, check")
    player.waits(1)
    queen = player.position().startswith("r1Q1kbnr/pp1b1ppp/2n5/8/8/8/PPP1PPPP/RNBK1BNR b")
    player.must(queen, "The new queen is not on the board.")
    taken = "Black has taken a queen 1 d4 e5" in player.words()
    player.must(taken, "A queen that was taken is counted as a pawn once the other side has a new one.")
