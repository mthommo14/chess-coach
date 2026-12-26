"""Somebody asks "Why is it bad?" about a mistake in their game and then opens "Puzzles from this game". The first puzzle
is that position, and "Castling was better" from before stands open under it, while the scoresheet says that the best move
is hidden until it is solved. It is so when the question got no answer, such as where no Claude is signed in."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.presses("Go through it")
    player.waits(4)
    player.presses("Why is it bad?")
    player.must_read("Castling was better")
    player.waits(3)
    player.presses("Back to the game")
    for _ in range(5):
        player.presses("Next moment")
    player.presses("Puzzles from this game")
    player.must_read("Your own mistakes from this game")
    player.waits(2)
    player.must("Castling was better" not in player.in_sight(), "The answer of the puzzle can be read under it.")
