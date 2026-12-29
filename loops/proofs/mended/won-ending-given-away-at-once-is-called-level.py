"""The player sets up a pawn ending that is won, and lets the win go with the first move, 1.Ke5. The page says of the
move that it "misses mate" and that "your win chance went from 100% to 50%", and of the whole game "Level draw." The
two stand under each other, and the second is not so: it was a win until the player moved. story in classify.py only
looks at how it stood after each move. How it stood before the first one (_win_at_start) it asks for a game that was
lost or won, and not for a draw. A set-up position is where this matters, because there the first move can be the one
that counts, and the same happens the other way round, when the other side gives its win away at once."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "4k3/8/3KP3/8/8/8/8/8 w - - 0 1"]\n[Result "1/2-1/2"]\n\n'
        "1. Ke5 Ke7 2. Kd5 Ke8 3. Kd6 Kd8 4. e7+ Ke8 5. Ke6 1/2-1/2"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Drew with Black")
    player.waits(1)
    player.must_read("1.Ke5 misses")
    lost = player.told(path)["moments"][0]
    player.must(lost["win_before"] > 90 and lost["win_after"] < 60, "The first move did not give the win away.")
    level = "Level draw" in player.in_sight()
    player.must(not level, "A draw is called level although the player gave a win away with the first move.")
    player.must_read("only drew")
