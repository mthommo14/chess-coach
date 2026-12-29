"""The player sets up a position to see whether it is mate, and presses "Study it". The page says "Checkmate. White
won", and on the scoresheet beside it "Go on, move something. The board is always yours." Black is mated and no piece
on the board can be moved. The same stands there for a stalemate. The words come from sentenceFor in board/plies.ts,
which asks whether there are moves yet and not whether the position is over. The comment above it says that it "never
says what is not so"."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("play/setup")
    player.presses("The position as a FEN")
    player.key("Control+a")
    player.types("R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1")
    player.key("Enter")
    player.presses("Study it")
    player.waits(1)
    player.must_read("Checkmate. White won")
    asked = "move something" in player.in_sight()
    player.must(not asked, "The page asks for a move on a board where the king is mated.")
