"""The player had a queen against a lonely king and gave stalemate. In the review of the game, at that last move, the
page offers "Play it on from here". Pressed, it opens a new game against the computer that is over before it begins: no
piece can be moved, the scoresheet says "Go on, move something. The board is always yours.", and "Go through it" does
nothing. afterGame in coach/offers.ts offers it whatever stands on the board. The same button for a game between two
AIs asks isOver first (aiOffers in aiTalk.ts)."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "8/P6k/5K2/8/8/8/8/8 w - - 0 1"]\n[Result "1/2-1/2"]\n\n'
        "1. a8=Q Kh6 2. Qd5 Kh7 3. Qc4 Kh6 4. Qf7 1/2-1/2"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Drew with Black")
    player.waits(1)
    player.must_read("4.Qf7 is stalemate")
    player.must("What was better?" in player.names(), "The page offers nothing after the last move of a drawn game.")
    offered = "Play it on from here" in player.names()
    player.must(not offered, "The page offers to play on from a stalemate, where nobody can move.")
