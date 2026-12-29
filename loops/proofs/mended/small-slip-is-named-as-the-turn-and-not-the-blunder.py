"""A player walks into the Lasker trap. 4.e3 is a small slip, from 56% to 49%, and 6.Bxb4 is the blunder that loses the
game, from 49% to 8%. The page says "One early blunder decided it. The turn came when you played 4.e3: your win chance
went from 56% to 49%", and right under it stands what 6.Bxb4 did. The line in the graph of the list stands at 4.e3 too,
where nothing falls. turning_point in classify.py takes the move that crossed 50% and looks for a bigger mistake only
within two or three plies of it, and this one comes four plies later. The clock has nothing to do with it here."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[Result "0-1"]\n[Termination "Black won by resignation"]\n\n'
        "1. d4 d5 2. c4 e5 3. dxe5 d4 4. e3 Bb4+ 5. Bd2 dxe3 6. Bxb4 exf2+ 7. Ke2 fxg1=N+ 8. Ke1 Qh4+ 9. Kd2 0-1"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Lost to Black")
    player.waits(3)
    player.must_read("One early blunder decided it")
    moves = player.told(path)["moves"]
    slip, blunder = moves[5]["win"] - moves[6]["win"], moves[9]["win"] - moves[10]["win"]
    named = "your win chance went from 56% to 49%" in player.in_sight()
    player.must(not (named and blunder > 3 * slip), "A small slip is named as the turn of a game that a blunder lost.")
