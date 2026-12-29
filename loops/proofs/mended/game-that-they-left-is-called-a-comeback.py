"""A player gives the queen away on move 3 and never gets anything back, and then the other side leaves the game. The
PGN says so in Chess.com's words: "White won - game abandoned". The page says "Came back from a losing position", with
the bar at 5% for the player on the last move. engine/README.md wants "They gave up a position that was not lost"
there, "and never a comeback", and a game that is fetched gets it. _ended in pasted.py knows "time" and "resign" in
that line and not "abandoned", so the end of a pasted game is lost, and the page does not say either that they
left."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[Result "1-0"]\n[Termination "White won - game abandoned"]\n\n'
        "1. e4 e5 2. Qh5 Nf6 3. Qxf7+ Kxf7 4. Nf3 Nc6 5. Bc4+ d5 1-0"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Beat Black")
    player.must_read("Scoresheet")
    player.waits(3)
    behind = player.told(path)["moves"][-1]["win"] < 20
    said = "Came back from a losing position" in player.in_sight()
    player.must(not (said and behind), "A game that they left while the player was losing is called a comeback.")
    player.must_read("They left the game after move 5")
