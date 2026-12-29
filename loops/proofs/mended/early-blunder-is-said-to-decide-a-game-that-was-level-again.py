"""White gives a knight away with 9.Nxe5, gets a queen for it on move 14, and stands at over 60% until 16.Qe3 loses
the game. The page says "One early blunder decided it. The turn came when you played 16.Qe3", which names two moves
for the same thing, and the early one decided nothing: the game was open again after it. story in classify.py looks at
the win chance after move 12 and at the mistakes up to there, and never at what comes later."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[Result "0-1"]\n[Termination "Black won by resignation"]\n\n'
        "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. O-O O-O 7. Re1 a6 8. Bb3 Ba7 9. Nxe5 dxe5 10. h3 Re8 "
        "11. Bg5 h6 12. Bh4 Be6 13. Ba4 Ng4 14. Bxd8 Nxf2 15. Qe2 Nxd3+ 16. Qe3 Rexd8 0-1"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Lost to Black")
    player.must_read("You resigned after move 16")
    open_again = player.told(path)["moves"][29]["win"] > 50
    said = "One early blunder decided it" in player.in_sight()
    player.must(not (said and open_again), "An early blunder is said to have decided a game that was open again.")
