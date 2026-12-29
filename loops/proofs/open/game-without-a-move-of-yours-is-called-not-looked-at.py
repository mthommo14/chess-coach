"""The player pastes a game in which White played 1.d4 and they resigned with Black. Stockfish has looked at it: its
page has a verdict and says so, and the line above the list counts it as looked at. The row in the list says "not looked
at yet", and it says so for good. The list takes a missing accuracy for a missing analysis (label in GameTable.tsx), and
somebody who has made no move has no accuracy."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = '[Result "1-0"]\n[Termination "White won by resignation"]\n\n1. d4 1-0'
    path = "/api/games/" + player.told("/api/games", pgn=game, side="black", yours=True, result=None)["id"]
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.waits(2)
    player.opens("games")
    player.waits(2)
    rows = [name for name in player.names() if name.startswith("Lost to White")]
    player.must(len(rows) > 0, "The game that was pasted is not in the list.")
    looked_at = player.told(path)["analysed"]
    said = any("not looked at yet" in name for name in rows)
    player.must(not (looked_at and said), "A game that was looked at is said not to be looked at yet.")
