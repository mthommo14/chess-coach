"""Somebody who is new to chess plays "Pawns only: be the first to make a queen" of the first lesson. Their pawn comes
to the last row, the app asks what it should become, and they take the knight. The game is over, and the page says "You
got the first queen at move 15, so you won." There is no queen on the board. playEnding in store/play.ts ends this
game with every promotion and calls it 'queen', and endOfPlay in coach/ended.ts puts that in words. For a player who
is just learning what a pawn can become, it is a false lesson. A knight or a rook should not count as a queen, or the
words should name the piece that was made. The script plays plain moves until White's pawn is first."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("you")
    player.presses("New to chess")
    player.waits(2)
    player.opens("lessons/step:pawn")
    player.presses("Pawns only: be the first to make a queen")
    player.must_read("Bring a pawn to the last row and make a queen.")
    for _ in range(200):
        board = chess.Board(player.position())
        if board.pieces(chess.KNIGHT, chess.WHITE):
            break
        over = "Again" in player.names()
        if over:
            player.presses("Again")
        if over or board.turn == chess.BLACK:
            player.waits(1)
            continue
        worth = {}
        for move in board.legal_moves:
            row, file = chess.square_rank(move.to_square), chess.square_file(move.to_square)
            after = board.copy()
            after.push(move)
            pawns = [(chess.square_rank(p), chess.square_file(p)) for p in after.pieces(chess.PAWN, chess.BLACK)]
            free = not [1 for r, f in pawns if r > row and abs(f - file) < 2]
            lost = board.is_attacked_by(chess.BLACK, move.to_square)
            pawn = board.piece_type_at(move.from_square) == chess.PAWN
            worth[move.uci()] = 40 * board.is_capture(move) - 30 * len([1 for r, f in pawns if r < 3])
            worth[move.uci()] += pawn * (2 * row + 12 * free - 10 * lost) + 900 * (move.promotion == chess.KNIGHT)
        player.moves(max(worth, key=worth.get))
        player.waits(1)
    player.must(chess.Board(player.position()).pieces(chess.KNIGHT, chess.WHITE), "No pawn of White became a knight.")
    player.must_read("so you won")
    player.must("You got the first queen" not in player.words(), "A pawn that became a knight is called a queen.")
