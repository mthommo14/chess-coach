"""Somebody lets a puzzle be shown, tries it again and solves it. The same explanation then stands there twice, one
under the other, and the second still says "Look at it once more before you go on", which they have just done."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.presses("Go through it")
    player.waits(4)
    for _ in range(5):
        player.presses("Next moment")
    player.presses("Puzzles from this game")
    player.waits(3)
    player.presses("Show me")
    player.waits(4)
    player.must_read("Look at it once more before you go on.")
    player.presses("Try it again")
    player.waits(2)
    player.moves("e8g8")
    player.waits(3)
    player.must_read("Solved")
    player.must(player.in_sight().count("3 moves keep the balance") == 1, "The same explanation stands there twice.")
