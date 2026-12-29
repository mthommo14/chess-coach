"""In Progress the player goes from "Missed a strong check" on to "Missed a forced mate", presses "Work on it", changes
their mind and goes back while the set is still being made, which takes a second on a slow line. A moment later the page
they went back to is gone, and they stand in the puzzles that they had just turned away from. openWhenHere in
drive/sets.ts is there to prevent this: whoever has gone somewhere else is told that the set is ready, with a button to
open it, and is not pulled back to it. It only asks whether the library is still "progress", and not which place in it
is open (at)."""

KIND = "does nothing"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("progress/missed_check")
    player.must_read("The best move was a check.")
    player.presses("Missed a forced mate")
    player.must_read("Stockfish had a forced mate for you.")
    player.waits(1)
    player.connection("slow")
    player.presses("Work on it")
    player.goes_back()
    for _ in range(20):
        if "is ready" not in player.words() and "The best move was a check." in player.words():
            player.waits(1)
    here = "The best move was a check." in player.words()
    player.must(here, "Whoever goes back from a mistake is pulled into its puzzles a moment later.")
    player.must_read("is ready")
