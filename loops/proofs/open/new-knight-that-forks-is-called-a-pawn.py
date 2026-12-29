"""A brilliant move of a pasted game: 1.Rxg7+ gives the rook, because after 1...Kxg7 the pawn on e7 becomes a knight
with 2.e8=N+, and the knight attacks the king and the queen. "Why is it brilliant?" shows that line, and the tip of
2.e8=N+ in it says "Your pawn attacks their king and queen." There is no pawn any more, a pawn on e8 attacks nothing,
and nobody is told that it has become a knight, which is the whole point of the move. A fork is looked for before a
promotion, and it names the piece that stood on e7 (_fork in captions.py)."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "8/p1q1Pkb1/1p3p2/8/1B6/8/PP6/1K4R1 w - - 0 1"]\n[Result "1-0"]\n'
        '[Termination "White won by resignation"]\n\n1. Rxg7+ Kxg7 2. e8=N+ Kf7 3. Nxc7 1-0'
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not any(m["mark"] == "brilliant" for m in player.told(path)["moves"]):
            player.waits(3)
    player.opens("games")
    player.presses("Beat Black")
    player.presses("1. rook takes g7, check, brilliant")
    player.presses("Why is it brilliant?")
    for _ in range(20):
        if "Play it" not in player.names():
            player.waits(2)
    player.points_at("pawn e8, becomes a knight, check")
    player.waits(1)
    said = player.words()
    player.must("king and queen" in said or "becomes a knight" in said, "The tip of the promotion says nothing of it.")
    player.must("pawn attacks" not in said, "A pawn that has become a knight is said to attack as a pawn.")
