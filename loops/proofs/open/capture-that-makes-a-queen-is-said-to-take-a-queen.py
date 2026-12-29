"""A puzzle from a pasted game: White has checkmate with 2.Re8, and tries 2.bxa8=Q, which takes the rook with the pawn
on b7 and makes a queen. The page says "2.bxa8=Q that takes a queen and a rook for a pawn. There was checkmate." The
queen of Black stands on d3 and has not been touched: the only thing taken is the rook. _missed_mate in commentary.py
compares the pieces before and after with exchange.haul and leaves out what the pawn became, so the player's new queen
is counted as one that was taken. haul has `made` for exactly that, "so nobody looks for a queen that was taken"."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "r5k1/1P1n1ppp/8/8/8/3q4/3r1PPP/4R1K1 b - - 0 1"]\n[Result "0-1"]\n'
        '[Termination "Black won by resignation"]\n\n1... Nb8 2. h3 Rd1 0-1'
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(60):
        if not any(m.get("puzzles") for m in player.told(path)["moves"]):
            player.waits(3)
    player.opens("games")
    player.waits(2)
    player.opens("games")
    player.presses("Lost to Black")
    player.presses("2. pawn h3, blunder")
    player.presses("Puzzles from this game")
    player.waits(3)
    player.must_read("White to play and win")
    player.moves("b7a8q")
    player.waits(4)
    player.must_read("There was checkmate.")
    black = len(chess.Board(player.position()).pieces(chess.QUEEN, chess.BLACK))
    said = "takes a queen" in player.words()
    player.must(not (black and said), "A move that takes a rook is said to take a queen that is still there.")
