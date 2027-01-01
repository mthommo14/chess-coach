"""A game against Stockfish is over. Under Games it stands as "Lost to Stockfish, step 4. Not gone through yet", so the
player can come back to it. They press "Again", the light button that Enter presses too, for another game first. Under
Games the one that was played is gone, with all its moves, and it is nowhere else either. Only "Undo" in the bar brings
it back, and that goes after a few seconds. playAgain in store/play.ts takes the moves off the same board, and that
board was the only place where the game was kept (library/games/here.ts)."""

KIND = "lost work"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.moves("e2e4")
    player.waits(3)
    player.moves("d2d3")
    player.waits(3)
    player.presses("Resign")
    player.must_read("You gave up at move 3.")
    player.presses("Menu and search")
    player.presses("Games")
    player.must_read("Not gone through yet")
    player.presses("Back to the board")
    player.presses("Again")
    player.must_read("A new game.")
    player.waits(10)
    player.presses("Menu and search")
    player.presses("Games")
    player.must_read("25 games, and I have looked at 24 of them.")
    there = "Lost to Stockfish" in player.words()
    player.must(there, "The game against Stockfish that is over is gone from the list after Again.")
