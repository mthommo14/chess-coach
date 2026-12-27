"""A puzzle from the set "Piece left hanging", rated 1954: 41.Qb6+ gives up the knight on d7 and wins both rooks.
The scoresheet marks it with !! and offers "Why is it brilliant?", and the answer is "Qb6+ is not brilliant: another
move is about as good". It is the only move that wins: Stockfish gives +7.5 for it and 0.0 for the next best. At the
depth that POST /api/brilliant/why looks to (LIMIT in brilliant_why.py) it still sees 0.0 for both, and the mark
that the library gave the puzzle is not asked."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    player.told("/api/training-sets", brilliant="left", count=1, first="lichess:4taXa")
    player.opens("puzzles")
    player.presses("Piece left hanging 1 puzzle")
    player.waits(3)
    player.moves("b3b6")
    player.waits(2)
    player.moves("b6b7")
    player.waits(2)
    player.moves("b7a8")
    player.must_read("Solved")
    player.presses("Why is it brilliant?")
    player.waits(12)
    said = "another move is about as good" in player.in_sight()
    player.must(not said, "The only move that wins is said to be about as good as another one.")
