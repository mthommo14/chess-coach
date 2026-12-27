"""On an iPad without a Pencil somebody draws an arrow with a finger and comes back later. The arrow is there, and the
button "Draw with your finger" is gone from the bar, because the eraser came and the pencil is the first to go when
the room is small. The menu "More" does not have it either, so nothing can be added to the drawing."""

KIND = "out of reach"
DEVICE = "tablet on its side"
DARK = False


def proof(player):
    player.opens("games")
    player.presses("Lost to sparring_partner_20")
    player.waits(3)
    player.presses("Draw with your finger")
    player.draws("d2", "d4", "drag")
    player.box("Take back the last thing drawn")
    player.reloads()
    player.waits(3)
    if "Draw with your finger" not in player.names():
        player.presses("More")
    player.must("Draw with your finger" in player.names(), "There is no way to draw with the finger again.")
