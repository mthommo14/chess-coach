"""A pasted game: after 1...Kd8 White could castle, which gives check with the rook while the king attacks the rook on
b2, so 2.O-O-O+ wins it. White plays 2.Ra3, and the page says that this "misses a way to win a rook with a discovered
attack", and "What was better?" says "It wins a rook with a discovered attack". Nothing is discovered: the king did not
stand between the rook on a1 and anything, and the rook on b2 is taken by the king itself. Lichess's tagger takes every
check that the moved piece does not give for a discovered one, and castling is such a move (discovered_check in
cook.py). _idea in commentary.py passes the word on."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    fen = "4k3/p5pp/8/8/8/8/1r3PPP/R3K3 b Q - 0 1"
    game = (
        f'[SetUp "1"]\n[FEN "{fen}"]\n[Result "0-1"]\n[Termination "Black won by resignation"]\n\n'
        "1... Kd8 2. Ra3 Kc7 0-1"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.waits(2)
    player.opens("games")
    player.presses("Lost to Black")
    player.presses("2. rook a3, blunder")
    player.presses("What was better?")
    player.must_read("was better. It wins a rook")
    without_the_king = chess.Board("3k4/p5pp/8/8/8/8/1r3PPP/R7 w - - 0 1")
    uncovered = without_the_king.attacks(chess.A1) & chess.SquareSet([chess.D8, chess.B2])
    said = "with a discovered attack" in player.words()
    player.must(not said or bool(uncovered), "Castling is called a discovered attack.")
