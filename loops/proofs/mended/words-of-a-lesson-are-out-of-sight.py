"""On a small phone a lesson begins and none of its words can be seen: the place between the board and the bar has only
"The coach is not signed in", so the player does not know what to do. It is so where no Claude is signed in on the
server."""

KIND = "cut off"
DEVICE = "small phone"
DARK = False


def proof(player):
    player.opens("lessons")
    player.presses("Rook")
    player.presses("Start the lesson")
    player.must_read("What do you play?")
    player.waits(2)
    player.must("What do you play?" in player.in_sight(), "Nothing of what the lesson asks can be seen.")
