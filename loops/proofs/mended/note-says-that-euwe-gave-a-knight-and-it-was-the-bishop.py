"""The encyclopedia's page about the Pearl of Zandvoort says "Euwe gave a knight for three pawns". The moves on the same
page say otherwise: 21.Nxf5 Bxc3 22.Nxd6 Qb8 23.Nxe4 Bf6. White's knight takes the three pawns and lives, it even ends
the game with 47.Ne4+. What Euwe gave is the bishop on c3. "A knight for pawns" stands under the move to find on that
page as well. The words are in `engine/src/chess_coach/knowledge/games/euwe-alekhine.md`."""

import re

import chess

KIND = "false chess"
DEVICE = "laptop"
DARK = False


def proof(player):
    player.opens("encyclopedia/games/euwe-alekhine")
    player.must_read("for three pawns")
    said = player.words()
    moves = re.sub(r"\d+\.", "", re.search(r"The whole game (1\..+?) A move to find", said).group(1)).split()
    board = chess.Board()
    for san in moves[:40]:
        board.push_san(san)
    before = len(board.pieces(chess.KNIGHT, chess.WHITE))
    for san in moves[40:47]:
        board.push_san(san)
    given = before - len(board.pieces(chess.KNIGHT, chess.WHITE))
    knight = "gave a knight" in said
    player.must(
        given or not knight, "The page says that White gave a knight, and in its moves that knight is still there."
    )
