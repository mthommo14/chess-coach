"""A brilliant move of a pasted game: 1.d7 leaves the knight on e6 to be taken, and a line of "Why is it brilliant?" is
1...Rcxe6 2.dxe8=Q+ Rxe8 3.Rxe8#. The tip of 2...Rxe8 in it says "They get a queen for their rook." It is the other way
round: they lose a rook and get a pawn, the one that had become a queen with the move before. White has as many queens
on that board as at the start. _takes in captions.py compares what the last two captures took, and does not see that
what is taken now was a pawn one move ago."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "4r1k1/5ppp/2rPN3/8/5q2/Q7/PP3PPP/4R1K1 w - - 0 1"]\n[Result "1-0"]\n'
        '[Termination "White won by checkmate"]\n\n1. d7 Rcxe6 2. dxe8=Q+ Rxe8 3. Rxe8# 1-0'
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not any(m["mark"] == "brilliant" for m in player.told(path)["moves"]):
            player.waits(3)
    player.opens("games")
    player.waits(2)
    player.opens("games")
    player.presses("Beat Black")
    player.presses("1. pawn d7, brilliant")
    player.presses("Why is it brilliant?")
    for _ in range(20):
        if "Play it" not in player.names():
            player.waits(2)
    player.must_read("you mate in 2")
    player.points_at("rook takes e8")
    player.waits(1)
    end = chess.Board("4r1k1/5ppp/4r3/8/5q2/Q7/PP3PPP/4R1K1 w - - 0 3")
    said = "get a queen for their rook" in player.words()
    white = len(end.pieces(chess.QUEEN, chess.WHITE))
    player.must(not (said and white == 1), "A pawn that became a queen is counted as a queen that they won.")
