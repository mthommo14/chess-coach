"""A queen sacrifice from the puzzles, rated 1821: 25.exf6 takes a knight and leaves the queen. The answer to "Why is it
brilliant?" says "If their rook takes the queen, you win material", which is right: by the end of the line White has a
knight and a bishop for a rook. The last move of that same line, 30.Kh3, has a tip that says "They have won a rook for
a bishop." The words of a line are counted from its first position (`_sum` in captions.py), and brilliant_why.py gives
the position after 25.exf6, so the knight that this move took is left out. The review of a game gives `start` for that.
The lines of a move that is tried again (try_move in desktop.py) leave it out as well."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    made = player.told("/api/training-sets", brilliant="queen", count=1, first="lichess:avSbH")
    player.opens("puzzles")
    player.presses(made["title"] + " 1 puzzle")
    player.waits(2)
    before = chess.Board(player.position())
    player.moves("e5f6")
    player.waits(2)
    player.moves("f6e7")
    player.waits(2)
    player.moves("e7e8q")
    player.waits(3)
    player.presses("Why is it brilliant?")
    for _ in range(20):
        if "Play it" not in player.names():
            player.waits(2)
    player.must_read("If their rook takes the queen, you win")
    player.scrolls(-100)
    line = player.names()[: player.names().index("Play it")]
    player.points_at(line[-1], line.count(line[-1]) - 1)
    player.waits(1)
    end = chess.Board(player.position())
    worth = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9}
    ahead = [
        sum(n * (len(at.pieces(kind, chess.WHITE)) - len(at.pieces(kind, chess.BLACK))) for kind, n in worth.items())
        for at in (before, end)
    ]
    said = "They have won" in player.words()
    player.must(not (said and ahead[1] > ahead[0]), "A line that leaves the player ahead is said to win them a rook.")
