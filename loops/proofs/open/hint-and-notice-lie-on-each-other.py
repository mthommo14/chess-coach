"""On a small phone the page Moves of a new board shows its hint "Go on, move something. The board is always yours." in
the same place as the words "The coach is not signed in", so that neither can be read. It is so where no Claude is
signed in on the server."""

KIND = "words over words"
DEVICE = "small phone"
DARK = False


def proof(player):
    player.opens("")
    player.presses("Moves")
    player.must_have_met_no("words over words", "Go on, move something.… / The coach is not signed…")
