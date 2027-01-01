"""A queen sacrifice from the puzzles, rated 1583: 17.Qxd5. When Black leaves the queen alone, White takes a knight with
the bishop, a pawn takes the bishop, and the queen takes that pawn. "Why is it brilliant?" says that this wins a knight
and a pawn, which is right. The tip of the last capture, 19.Qxc6, says "You get a pawn for your bishop." That would be
a bad trade, and it is not so: the bishop went for a knight, and the pawn came on top. _takes in captions.py looks only
at the capture before, and not at where the trade on that square began. After two queens have come off it says "You get
a rook for your queen" of a rook that was won for nothing."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    made = player.told("/api/training-sets", brilliant="queen", count=1, first="lichess:AfAd5")
    player.opens("puzzles")
    player.presses(made["title"] + " 1 puzzle")
    player.waits(2)
    board = chess.Board(player.position())
    player.moves("d1d5")
    player.waits(2)
    player.moves("e4f6")
    player.waits(2)
    player.moves("f6d5")
    player.waits(3)
    player.presses("Why is it brilliant?")
    for _ in range(20):
        if "Play it" not in player.names():
            player.waits(2)
    player.must_read("you win a knight and a pawn")
    player.points_at("queen takes c6")
    player.waits(1)
    for uci in ("d1d5", "d8e7", "b5c6", "b7c6", "d5c6"):
        board.push(chess.Move.from_uci(uci))
    knights = len(board.pieces(chess.KNIGHT, chess.WHITE)) - len(board.pieces(chess.KNIGHT, chess.BLACK))
    said = "You get a pawn for your bishop" in player.words()
    player.must(not (said and knights == 2), "A bishop that took a knight is said to have been given for a pawn.")
