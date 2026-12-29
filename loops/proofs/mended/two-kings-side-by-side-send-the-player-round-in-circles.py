"""Somebody who is new sets up a position with the two kings beside each other. The page says "Black is in check, so
Black has to be the one to move". They press Black, and it says "White is in check, so White has to be the one to
move". They press White, and it is Black again. Neither helps, because this is no position whoever is to move: the
kings touch, and nobody says so. problemOf in setup.ts only asks whether the side that waits is in check. Its test
holds the first sentence for "kings side by side" and never presses Black, so it has to change with the mend. The same
happens when both kings are in check at once."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.presses("Add a game or a position")
    player.presses("Set up a position")
    player.must_read("Who is to move")
    player.presses("The position as a FEN")
    player.key("Control+a")
    player.types("8/8/8/4k3/4K3/8/8/7R w - - 0 1")
    player.key("Enter")
    player.waits(1)
    first = "Black is in check, so Black has to be the one to move" in player.in_sight()
    player.presses("Black")
    player.waits(1)
    then = "White is in check, so White has to be the one to move" in player.in_sight()
    player.must(not (first and then), "The page asks for the other side to move, whichever side it is.")
