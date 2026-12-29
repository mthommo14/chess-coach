"""Black gives away the queen with 7...Qxd4, and the players agree a draw there. The bar beside the board stands at 94%
for the player, who has a queen to take, and the words under the board are "Level draw." It was no level game that was
drawn, and the player does not hear that they gave away a win. story in classify.py leaves the last move out, which is
right for a mate and wrong here, and it also wants a won position to last for two moves."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[Result "1/2-1/2"]\n[Termination "Game drawn by agreement"]\n\n'
        "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Qe7 6. Re1 Qc5 7. d4 Qxd4 1/2-1/2"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Drew with Black")
    player.waits(3)
    player.must_read("You agreed a draw after move 7")
    said = "Level draw" in player.in_sight()
    ahead = player.told(path)["moves"][-1]["win"] > 90
    player.must(not (said and ahead), "A draw in a position that the player was winning is called level.")
