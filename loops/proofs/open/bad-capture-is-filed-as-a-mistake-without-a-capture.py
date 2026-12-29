"""The player takes the pawn on f2 with the bishop, 24...Bxf2, and that is the blunder of the game. Progress files it
under "Slipped in the middlegame", which it explains as "A costly mistake with no capture, check or tactic behind it."
The mistake was a capture. In the same way a capture in the opening is filed under "A costly quiet mistake in the
first ten moves." pattern in classify.py gives a mistake to these two when no other kind fits, and does not ask whether
the move took something or gave check. Of the player's own 24 games, six of 37 under the first name are captures or
checks. Either the words should not say it, or such a move should get a kind of its own."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "r2r2k1/1b3pp1/1pp2q1p/2bP4/1pP5/5B1P/P2B1PP1/1R1QR2K b - - 1 24"]\n[Result "0-1"]\n\n'
        "24... Bxf2 25. Re4 cxd5 26. cxd5 Bc5 27. Rf4 Qe5 28. Rg4 Bxd5 0-1"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="black", yours=True, result=None)["id"]
    player.opens("progress")
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    blunder = player.told(path)["moments"][0]
    player.must(blunder["move"] == "24...Bxf2" and blunder["pattern"] is not None, "The capture is no mistake here.")
    kinds = [m for m in player.told("/api/progress")["mistakes"] if m["title"] == blunder["pattern"]]
    player.must(len(kinds) == 1, "Progress does not have the kind of mistake that the game names.")
    player.opens("progress/" + kinds[0]["pattern"])
    player.must_read(kinds[0]["meaning"])
    false = "no capture" in kinds[0]["meaning"] or "quiet" in kinds[0]["meaning"]
    player.must(not false, "A capture is filed under the mistakes that are said to have no capture behind them.")
