"""The best known trap for Black after 3.Bc4: White takes the pawn on e5 and then the one on f7, and 5...Qxg2 answers
with the pawn on g2 and an attack on the rook. The page says of that move "Takes back, and comes out ahead." Nothing is
taken back: White's last capture was on f7, where the knight still stands, and the queen took another pawn on the other
side of the board. Whoever reads it looks for a trade that was not there, and is not told what the move does. _won in
commentary.py says "Takes back" of every capture that comes after a capture, on whatever square, in both of its
sentences that end in "comes out ahead". It knows the square of the last capture, and only asks for it elsewhere."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[Result "0-1"]\n[Termination "Black won by checkmate"]\n\n'
        "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="black", yours=True, result=None)["id"]
    for _ in range(60):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.waits(2)
    player.opens("games")
    player.presses("Beat White")
    player.presses("5... queen takes g2")
    player.waits(1)
    before = chess.Board("r1b1kbnr/pppp1Npp/8/6q1/2BnP3/8/PPPP1PPP/RNBQK2R b KQkq - 0 5")
    player.must("5..." in player.in_sight() and "ahead" in player.in_sight(), "Nothing is said of the capture on g2.")
    there = before.piece_at(chess.G2) == chess.Piece(chess.PAWN, chess.WHITE) and bool(before.piece_at(chess.F7))
    said = "takes back" in player.words().lower()
    player.must(not (there and said), "A queen that takes a pawn where nothing was taken is said to take back.")
