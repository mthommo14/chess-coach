"""Under Games the player presses "Won". The page says "14 games you won.", and the first game under it is "Lost to
Stockfish". With "Drawn" it says "No games that you drew." over the same lost game, and it also stands there when
somebody looks for "vienna", whatever was played in it. The games against Stockfish that nobody has gone through yet
come from the boards of the browser (Here in library/Games.tsx), and what was picked or typed over the list is never
asked for them."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.moves("d2d4")
    player.waits(3)
    player.presses("Resign")
    player.must_read("You gave up at move 2.")
    player.opens("games")
    player.must_read("Lost to Stockfish")
    player.presses("Won")
    player.must_read("14 games you won.")
    player.waits(1)
    player.must("Lost to Stockfish" not in player.words(), "A lost game stands first among the games that were won.")
    player.presses("Lost")
    player.must_read("Lost to Stockfish")
