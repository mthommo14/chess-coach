"""A pasted game that ends in perpetual check: 1.Rh8+ gives the rook, and the queen then takes a knight and checks for
ever. "Why is it brilliant?" says "If their king takes the rook, you stay 2 points behind, but your win chance is 50%."
White is not behind at all. White was 4 points ahead before the move and is 2 points ahead at the end of the line that
stands under these words, with a queen and two knights against a queen and a rook. _outcome in brilliant_why.py counts
what the move and its line have cost, and says it as if both sides had been level before."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    fen = "3n2k1/5pp1/8/4r3/N4N2/6QR/q4PPP/6K1 w - - 0 1"
    line = ["h3h8", "g8h8", "g3h4", "h8g8", "h4d8", "g8h7", "d8h4"]
    game = (
        f'[SetUp "1"]\n[FEN "{fen}"]\n[Result "1/2-1/2"]\n[Termination "Game drawn by agreement"]\n\n'
        "1. Rh8+ Kxh8 2. Qh4+ Kg8 3. Qxd8+ Kh7 4. Qh4+ 1/2-1/2"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not any(m["mark"] == "brilliant" for m in player.told(path)["moves"]):
            player.waits(3)
    player.opens("games")
    player.waits(2)
    player.opens("games")
    player.presses("Drew with Black")
    player.presses("1. rook h8, check, brilliant")
    player.presses("Why is it brilliant?")
    for _ in range(20):
        if "Play it" not in player.names():
            player.waits(2)
    player.must_read("If their king takes the rook, you")
    board = chess.Board(fen)
    for uci in line:
        board.push(chess.Move.from_uci(uci))
    worth = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9}
    ahead = sum(
        n * (len(board.pieces(kind, chess.WHITE)) - len(board.pieces(kind, chess.BLACK))) for kind, n in worth.items()
    )
    said = "points behind" in player.words()
    player.must(not (said and ahead > 0), "A player who has more pieces is told that they stay behind.")
