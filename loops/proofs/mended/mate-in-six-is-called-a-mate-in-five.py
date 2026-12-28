"""A puzzle from Lichess whose answer runs from 47.Kg2 to 52.Qd8#, which is six moves, and Stockfish says mate in 6 as
well. The explanation under it says "47.Kg2 mates in 5". Lichess's theme mateIn5 means five moves or more, and
library_explanation in catalog.py takes it for exactly five. Of the 80 puzzles with that theme in the library of the
made-up player 13 take longer, one of them nine moves."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    made = player.told("/api/training-sets", count=1, first="lichess:atVRq")
    player.opens("puzzles")
    player.presses(made["title"] + " 1 puzzle")
    player.waits(3)
    player.presses("Show me")
    player.waits(8)
    player.waits(6)
    player.must_read("Look at it once more before you go on.")
    player.must("mates in 5" not in player.in_sight(), "A mate that takes six moves is said to take five.")
