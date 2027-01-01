"""A quiet rook sacrifice from the puzzles, rated 2069: 25.Rc6. The answer to "Why is it brilliant?" says "If their
bishop takes the rook, nothing is won back at once, but your win chance is 97%." The line that it prints under these
very words is 25...Bxc6 26.dxc6+ Kh8 27.Qxd6: the bishop is won back at once, and the queen of Black one move later.
_outcome in brilliant_why.py counts only at quiet points of the line. In this one a capture follows a capture to its
end, so there is none, and it takes "not counted" for "nothing". So the player is told the opposite of the point."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    made = player.told("/api/training-sets", brilliant="quiet", count=1, first="lichess:8fiEM")
    player.opens("puzzles")
    player.presses(made["title"] + " 1 puzzle")
    player.waits(2)
    player.moves("c1c6")
    player.waits(2)
    player.moves("c6d6")
    player.waits(3)
    player.presses("Why is it brilliant?")
    for _ in range(20):
        if "Play it" not in player.names():
            player.waits(2)
    player.must_read("If their bishop takes the rook")
    board = chess.Board("2r3k1/pbr3bp/1pRq2p1/3Pp3/P3Pp2/5N2/BP4PP/3Q1RK1 b - - 4 25")
    for uci in ("b7c6", "d5c6", "g8h8", "d1d6"):
        board.push(chess.Move.from_uci(uci))
    won_back = not board.pieces(chess.QUEEN, chess.BLACK) and len(board.pieces(chess.BISHOP, chess.BLACK)) == 1
    said = "nothing is won back at once" in player.words()
    player.must(not (won_back and said), "A line that wins a bishop and a queen is said to win nothing back.")
