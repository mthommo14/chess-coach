"""A player loses on time with a queen more. The page says "Lost on time in a winning position. The turn came when you
played 3.Nxe5: your win chance went from 53% to 21%". Black gave the queen away two moves later, and from there on the
player stood at 95%, as the graph beside it shows, so that move did not turn the game. turning_point in classify.py
means "the move after which the loser was never level again", and does not look whether the loser was. The verdicts of
the made-up player's games 900000103 and 900000122 are wrong in the same way."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[Result "0-1"]\n[Termination "Black won on time"]\n\n'
        "1. e4 e5 2. Nf3 Nc6 3. Nxe5 Nxe5 4. d4 Ng6 5. Bc4 Qg5 6. Bxg5 f6 7. Be3 d6 8. O-O Bd7 9. Nc3 O-O-O 0-1"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Lost to Black")
    player.must_read("Lost on time in a winning position")
    named = "The turn came when you played" in player.in_sight()
    ahead = player.told(path)["moves"][-1]["win"] > 90
    player.must(not (named and ahead), "A move is said to have turned a game that the player was winning at its end.")
