"""A pasted game: Black puts the rook on h4, where nothing guards it and the bishop on g3 can take it. White plays
2.Kd2, and the page says "2.Kd2 misses a way to win a rook with a pin." There is no pin in it: 2.Bxh4 takes a free rook.
The knight on c6 has been pinned by the bishop on b5 all along, on the other side of the board, and has nothing to do
with it, so whoever looks for the pin finds the wrong move. The comment names the first tactic that Lichess's tagger
finds anywhere on the board during the line (_idea in commentary.py), and asks not whether the material is won by it."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "4k2r/ppp2pp1/2n5/1B6/3P4/6B1/PPP2PPP/4K3 b k - 0 1"]\n[Result "0-1"]\n'
        '[Termination "Black won by resignation"]\n\n1... Rh4 2. Kd2 Rxd4+ 0-1'
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.waits(2)
    player.opens("games")
    player.presses("Lost to Black")
    player.presses("2. king d2, blunder")
    player.waits(1)
    player.must_read("misses a way to win a rook")
    player.must("with a pin" not in player.words(), "A rook that stands free is said to be won with a pin.")
