"""Somebody has to leave and resigns after five moves of the Ruy Lopez, all of them from the book. The bar stands at
53% from the first move to the last, and the page says "Slipped away over several moves. You resigned after move 5".
Nothing slipped, and there were not even several moves: 1. e4 e5 and a resignation gets the same words. The winner of
such a game reads "They gave up a position that was not lost". story in classify.py has that for a win only, and a
lost game to which nothing else fits is "outplayed" there. A game that is resigned with a queen more reads the
same."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[Result "0-1"]\n[Termination "Black won by resignation"]\n\n'
        "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 0-1"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Lost to Black")
    player.must_read("You resigned after move 5")
    level = all(45 < move["win"] < 60 for move in player.told(path)["moves"])
    said = "Slipped away over several moves" in player.in_sight()
    player.must(not (said and level), "A game that was level to its last move is said to have slipped away.")
