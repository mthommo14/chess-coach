"""On a small phone the bar says "ChessBrain does not answer. Check that it is running on your.." when the connection is
gone, and the end with what to do, "then try again", is cut off."""

KIND = "cut off"
DEVICE = "small phone"
DARK = False


def proof(player):
    player.opens("lessons")
    player.presses("Rook")
    player.presses("Start the lesson")
    player.waits(3)
    player.moves("e1f1")
    player.connection("none")
    player.presses("Go on")
    player.must_read("ChessBrain does not answer.")
    player.must("then try again" in player.in_sight(), "The end of what the bar says cannot be read.")
