"""Somebody corrects the FEN on the page "Set up a position", and for a moment there are two white kings in it. The
whole page is gone: "This part stopped working. The rest is fine." with "Load it again", and pressing that brings the
same words each time. The field in which the FEN could be put right is gone with it, so only loading the site anew
helps. readSetup in setup.ts lets a second king of a side in, problemOf there never counts them, and chess.js throws on
such a position. With the pieces it cannot happen, because put() takes the first king away."""

KIND = "broken"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.presses("Add a game or a position")
    player.presses("Set up a position")
    player.must_read("Who is to move")
    player.presses("The position as a FEN")
    player.key("Control+a")
    player.types("4k3/8/8/8/8/8/8/K6K")
    player.waits(1)
    for _ in range(2):
        if "Load it again" in player.names():
            player.presses("Load it again")
            player.waits(1)
    there = "The position as a FEN" in player.names()
    player.must(there, "The page for setting up a position is gone, and loading it again does not bring it back.")
