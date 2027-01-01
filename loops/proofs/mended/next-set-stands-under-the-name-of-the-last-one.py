"""The player does the set "Mate in one" and goes on with its button "Next step: Nothing left loose". Eight other
puzzles come, the first with "White to play and win", and at the head of the talk still stands "Mate in one". There is
no mate in one on the board, and whoever goes by the name looks for it. Among all boards the thread says "10 of 10
done" while eight puzzles wait in it. mainOf in store/names.ts names a thread after its first board. For lessons it
says that the next one in the same thread is what the thread is about, and for sets of puzzles it does not."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("puzzles")
    player.presses("Mate in one")
    player.must_read("Puzzle 1 of 10")
    player.waits(2)
    player.must("Mate in one Puzzles" in player.in_sight(), "The head of the talk does not name the set.")
    for _ in range(10):
        player.presses("Skip")
        player.waits(1)
    player.presses("Next step: Nothing left loose")
    player.must_read("Puzzle 1 of 8")
    player.waits(2)
    player.must(
        "Mate in one Puzzles" not in player.in_sight(), "The next set of puzzles stands under the name of the last one."
    )
