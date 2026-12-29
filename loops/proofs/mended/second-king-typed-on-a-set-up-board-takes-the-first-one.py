"""Somebody sets up a position with the keyboard. The page tells them how: go to a square and type the letter of a
piece, "N is a white knight, and N again a black one". They type K on e1 for the white king, go to e8 and type K twice
for the black one. The black king comes, and the white one is gone from e1: "White needs a king." The first K on e8 is
taken for a white king, and as each side has one king it moves the one from e1 there (put in board/play/setup.ts). The
second K makes a black king of it. So the black king can never come second in this way."""

import re

KIND = "lost work"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("play/setup")
    player.must_read("With the keyboard, go to a square and type the letter of a piece")
    player.presses("An empty board")
    player.must_read("Take pieces from the trays, and put them on the board.")
    for _ in range(30):
        if not re.match("[a-h][1-8]", player.has_focus()):
            player.key("Tab")
    player.must(player.has_focus().startswith("e1"), "The keyboard does not get to the board.")
    player.key("k")
    player.must_read("Black needs a king.")
    player.key("ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp")
    player.must(player.has_focus().startswith("e8"), "The arrow keys do not lead to e8.")
    player.key("k", "k")
    player.waits(1)
    player.must("White needs a king." not in player.words(), "Typing the black king takes the white one off the board.")
    player.must_read("Neither side can win this.")
