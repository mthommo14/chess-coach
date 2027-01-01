"""On a small phone somebody goes through a game, and of what the coach says about a moment nothing can be read: the board
takes all of the room between the tabs and the answers. It is the same when the phone is held sideways. And the button
that goes on to the next moment runs over the edge where there are three of them: of the glass, or of the sheet beside
the board."""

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
    for width, height in ((390, 664), (320, 568), (568, 320), (580, 320), (667, 375), (390, 844)):
        player.resizes(width, height)
        player.waits(1)
        tabs, answer = player.box("Coach"), player.box("What was better?")
        # Four lines of 25, and the line that says which moment it is.
        room = answer["y"] - tabs["y"] - tabs["h"]
        player.must(room >= 4 * 25 + 26, "There is no room for four lines of the coach.")
        # Upright their row goes to the edge of the glass. Beside the board it is cut off before that, by the box that it
        # shares with the text box, and "Send" is the last thing in there.
        last, send = player.box("Next moment"), player.box("Send") if width > height else {"x": width, "w": 0}
        # One pixel for the rounding of both numbers.
        fits = last["x"] + last["w"] <= send["x"] + send["w"] + 1
        player.must(fits, "The button to the next moment runs over the edge.")
