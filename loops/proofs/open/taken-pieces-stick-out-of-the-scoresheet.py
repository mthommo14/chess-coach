"""On a tablet that is held upright the small pictures of what a side has taken are wider than the scoresheet at the end
of a long game, and the last ones lie outside it on the table."""

KIND = "cut off"
DEVICE = "tablet"
DARK = False


def proof(player):
    player.opens("games")
    player.presses("sparring_partner_14")
    player.presses("44... queen takes d6")
    player.must_have_met_no("cut off", "pictures of taken")
