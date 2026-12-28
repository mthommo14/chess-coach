"""A pawn goes to the last row and becomes a queen, and the review says of that move: "2.b8=Q sets up promoting a pawn,
which wins a queen for a pawn". Nothing is set up, the pawn is a queen already, and White has no other pawn that could
become one soon. Six of ten promotions that were tried and are no fork and no mate got this sentence. _won in
commentary.py asks _idea for the tactic of the line, and the line begins with the move itself, so the theme "promotion"
is found in the very move that is said to prepare it. The second half, a queen that nobody had to lose, is the bug of
wrong-try-is-said-to-let-them-win-a-queen-that-is-not-there."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "5k2/1P3p1p/6p1/8/8/2r5/2p3PP/2R3K1 b - - 0 1"]\n[Result "1-0"]\n\n'
        "1... Kg7 2. b8=Q Rc7 3. Qxc7 1-0"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Beat Black")
    player.presses("2. pawn b8, becomes a queen")
    player.waits(1)
    player.must_read("2.b8=Q")
    player.must(player.position().startswith("1Q6/5pkp/"), "The board does not show the new queen on b8.")
    said = "sets up promoting a pawn" in player.words()
    player.must(not said, "A pawn that has just become a queen is said to set up promoting a pawn.")
