"""The player has a puzzle open and opens ChessBrain in a second window beside it, which shows the same puzzle. From
then on it begins again about once a second in both windows, without an end: the other side's move is played, taken
back and played again. A piece that the player holds at that moment falls back, so only a quick hand gets a move in.
Each window saves what it has done and the other takes it over. adopt in store/persist.ts gets the puzzle without its
session, so the set is loaded again, its first move is played again, that is saved, and so on. A game against
Stockfish and a lesson stand still in two windows."""

KIND = "stuck"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("puzzles")
    player.presses("One after another")
    player.must_read("Puzzle 1")
    player.waits(3)
    alone = [player.position()]
    for _ in range(8):
        player.waits(0.4)
        alone.append(player.position())
    player.must(len(set(alone)) == 1, "The puzzle does not stand still in one window.")
    player.opens_window("")
    player.must_read("Puzzle 1")
    player.waits(3)
    beside = [player.position()]
    for _ in range(8):
        player.waits(0.4)
        beside.append(player.position())
    player.must(alone[0] in beside, "The second window shows another puzzle.")
    player.must(set(beside) == {alone[0]}, "With a second window open the puzzle begins again and again.")
