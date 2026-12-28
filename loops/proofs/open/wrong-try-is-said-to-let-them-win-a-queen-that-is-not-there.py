"""A puzzle with only kings and pawns on the board. After a wrong try the page says "49.Ka5 lets them win a queen,
starting with 49...Kf7". The player has no queen to lose: Black's pawn becomes one at the end of the line. The
explanation of a puzzle says "a new queen" there (`made` in exchange.haul), so that nobody looks for a queen that was
taken. The words of a wrong try and of a move in a game (_Move.haul in commentary.py) leave that out."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    made = player.told("/api/training-sets", count=1, first="lichess:ihJWM")
    player.opens("puzzles")
    player.presses(made["title"] + " 1 puzzle")
    player.waits(3)
    player.moves("b6a5")
    player.waits(6)
    player.must_read("That takes you from")
    said = "win a queen" in player.in_sight()
    player.must(not said, "A wrong try is said to lose a queen where the player has none.")
