"""On a small phone the pages are nearly hidden where no Claude is signed in on the server: four lines about that stand
over the text box, and the list of games has room for one game."""

KIND = "cut off"
DEVICE = "small phone"
DARK = False


def proof(player):
    player.opens("games")
    player.must_read("sparring_partner_24")
    player.waits(2)
    player.must("sparring_partner_24" in player.in_sight(), "Of the list of games only the first can be seen.")
