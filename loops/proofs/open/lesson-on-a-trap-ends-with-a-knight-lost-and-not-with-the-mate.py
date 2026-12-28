"""The lesson "The Fishing Pole trap" shows its trap: 5.h3 h5 6.hxg4 hxg4 7.Ne1 Qh4. Black mates now, whatever White
does (Stockfish: in 3 at most). The last words of the lesson are "They have won a knight.", as if the trap had gone
wrong, and nothing says that a mate is threatened. The trap in the lesson on the Berlin Defence ends in the same way.
On the last quiet move of a line captions.py counts the pieces (`_sum`) before it asks what the move does (`_quiet`),
so "You threaten mate." is never reached when a piece was given for it."""

import chess

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("encyclopedia/openings/fishing-pole")
    player.presses("Teach me this")
    player.presses("Play it for me")
    for _ in range(20):
        if "A trap, 0% done" not in player.names():
            player.waits(2)
    player.presses("A trap, 0% done")
    for _ in range(20):
        if "PPPP1PP1/RNBQNRK1" not in player.position():
            player.waits(2)
    player.waits(3)
    player.must_read("6.hxg4 looks natural, and it is a mistake")
    board = chess.Board(player.position())
    board.push(chess.Move.null())
    mates = [move for move in board.legal_moves if board.san(move).endswith("#")]
    said = player.in_sight().split("it is a mistake")[-1].lower()
    lost = "they have won a knight" in said and "mate" not in said
    player.must(not (mates and lost), "A trap that ends with a mate to come is said to have lost a knight.")
