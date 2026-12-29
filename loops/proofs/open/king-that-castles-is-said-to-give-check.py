"""A brilliant move of a pasted game: 1.Bd7+ gives the bishop, because after 1...Kxd7 White castles with check and the
king takes the rook on b2. "Why is it brilliant?" shows that line, and the tip of 2.O-O-O+ in it says "Your king gives
check." A king can never give check: here it is the rook. The words name the piece that has moved (_caption in
captions.py), and the piece that gives the check is another one when a side castles and in every discovered check."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "2n5/p5pp/2B1k3/8/8/8/1r3PPP/R3K3 w Q - 0 1"]\n[Result "1-0"]\n'
        '[Termination "White won by resignation"]\n\n1. Bd7+ Kxd7 2. O-O-O+ Nd6 3. Kxb2 1-0'
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not any(m["mark"] == "brilliant" for m in player.told(path)["moves"]):
            player.waits(3)
    player.opens("games")
    player.presses("Beat Black")
    player.presses("1. bishop d7, check, brilliant")
    player.presses("Why is it brilliant?")
    for _ in range(20):
        if "Play it" not in player.names():
            player.waits(2)
    player.points_at("castles queenside, check")
    player.waits(1)
    said = player.words()
    player.must("with check" in said or "gives check" in said, "The tip of the castling says nothing of its check.")
    player.must("king gives check" not in said, "A king is said to give check.")
