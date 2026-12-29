"""A pasted game that a stalemate saves: 1.Rg8+ is brilliant, as after 1...Kxg8 White has no legal move and is not in
check, so the game is drawn. "Why is it brilliant?" says of that: "If their king takes the rook, you stay 5 points
behind, but your win chance is 50%." The word stalemate is nowhere in the answer, and neither is the word draw. There is
no win chance any more and nothing to stay behind in, because the game is over, and that is the whole idea of the move.
_outcome in brilliant_why.py has words for a mate and for a count of the pieces, and none for a line that ends in a
draw. The review itself knows it, and says of 1...Kxg8 "Stalemate: there is no legal move"."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "7k/8/8/8/8/7p/5q2/6RK w - - 0 1"]\n[Result "1/2-1/2"]\n'
        '[Termination "Game drawn by stalemate"]\n\n1. Rg8+ Kxg8 1/2-1/2'
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not any(m["mark"] == "brilliant" for m in player.told(path)["moves"]):
            player.waits(3)
    player.opens("games")
    player.waits(2)
    player.opens("games")
    player.presses("Drew with Black")
    player.presses("1. rook g8, check, brilliant")
    player.presses("Why is it brilliant?")
    for _ in range(20):
        if "Play it" not in player.names():
            player.waits(2)
    player.must_read("If their king takes the rook")
    after = player.words().split("If their king takes the rook")[-1].lower()
    over = chess.Board("6k1/8/8/8/8/7p/5q2/7K w - - 0 2").is_stalemate()
    told = "stalemate" in after or "draw" in after
    player.must(told or not over, "A sacrifice that ends in stalemate is explained without a word of the draw.")
