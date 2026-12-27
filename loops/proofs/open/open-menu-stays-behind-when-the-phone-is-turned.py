"""On the page of all boards somebody opens the menu of a board and turns the phone on its side. The menu stays where
it was, half of it below the window, so that "Delete" cannot be reached, and lies over the bar with the way back."""

KIND = "out of reach"
DEVICE = "small phone"
DARK = False


def proof(player):
    player.opens("games")
    player.presses("Lost to sparring_partner_20")
    player.waits(2)
    player.presses("All boards")
    player.presses("More for")
    player.resizes(568, 320)
    player.waits(2)
    player.must_have_met_no("out of reach", "Delete")
