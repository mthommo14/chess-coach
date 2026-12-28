"""Black has just put a pawn beside the white one, from f7 to f5, and the player wants to look at the capture en
passant. They type the FEN on the page "Set up a position", where the field asks for "The position as a FEN", and press
"Study it". Its "f6" is thrown away without a word: the board does not take the pawn, and says "The pawn cannot go to
f6.", which is false in the position that was typed. The same FEN under "Paste a game or a position" keeps it. fenOf in
setup.ts always writes "-" there, and readSetup does not keep what stood in its place."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("play/setup")
    player.must_read("Who is to move")
    player.presses("The position as a FEN")
    player.key("Control+a")
    player.types("rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3")
    player.presses("Study it")
    player.waits(2)
    there = player.position().startswith("rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w")
    player.must(there, "The position that was typed is not on the board.")
    player.moves("e5f6")
    player.waits(1)
    took = player.position().startswith("rnbqkbnr/ppp1p1pp/5P2/3p4/8/8/PPPP1PPP/RNBQKBNR b")
    player.must(took, "The pawn does not take en passant in the position whose FEN allows it.")
