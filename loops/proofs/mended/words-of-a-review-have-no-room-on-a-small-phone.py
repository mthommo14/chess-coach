"""On a small phone somebody goes through a game, and of what the coach says about a moment nothing can be read: the board
takes all of the room between the tabs and the answers. It is the same when the phone is held sideways. And the button
that goes on to the next moment runs over the edge of the glass where there are three of them."""

KIND = "cut off"
DEVICE = "phone"
DARK = False


def proof(player):
    player.opens("games")
    player.presses("sparring_partner_20")
    player.waits(2)
    player.presses("Next moment")
    player.waits(2)
    player.must_read("Why is it bad?")
    for width, height in ((390, 664), (320, 568), (568, 320), (667, 375), (390, 844)):
        player.resizes(width, height)
        player.waits(1)
        tabs, answer = player.box("Coach"), player.box("What was better?")
        # Four lines of 25, and the line that says which moment it is.
        room = answer["y"] - tabs["y"] - tabs["h"]
        player.must(room >= 4 * 25 + 26, "There is no room for four lines of the coach.")
        last = player.box("Next moment")
        player.must(last["x"] + last["w"] <= width, "The button to the next moment runs over the edge.")
