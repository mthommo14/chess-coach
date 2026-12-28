"""Somebody plays against Stockfish, and pastes a position on a second board. A pawn too many has slipped into its FEN:
White has nine. The page "Set up a position" refuses that ("White has more than eight pawns", problemOf in setup.ts),
but pasteBoard in actions.ts never asks it. Stockfish stops at such a position, and because one Stockfish serves all
the boards, it is gone from the game as well: "Stockfish did not start" stands there, and the next move of the game
gets no answer."""

KIND = "stuck"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.moves("e2e4")
    for _ in range(20):
        if " b " in player.position():
            player.waits(1)
    first = player.position()
    player.must(" w " in first, "Stockfish does not answer the first move of a game.")
    player.presses("Add a game or a position")
    player.presses("Paste a game or a position")
    player.types("4k3/8/8/8/8/P7/PPPPPPPP/4K3 w - - 0 1")
    player.presses("Put it on the board")
    player.waits(6)
    if "Cancel" in player.names():
        player.presses("Cancel")
        player.waits(1)
    beside = [name for name in player.names() if "Your move" in name]
    player.presses(beside[0])
    player.waits(2)
    player.must(player.position() == first, "The game against Stockfish is not as it was left.")
    player.moves("g1f3")
    for _ in range(20):
        if " b " in player.position():
            player.waits(1)
    answered = " w " in player.position()
    player.must(answered, "Stockfish does not answer in the game after a position was pasted on another board.")
