"""A pawn is about to become a queen in a game against Stockfish, and the player types the move as beginners write it:
"e8". It is not played, and the reason is false: "That would leave your king in check." No black piece is near the king,
and the same move typed as "e8=Q" is played at once. moveTyped in typed.ts finds no move without the new piece, and
whyNotTyped then asks whyNot in refused.ts, which takes every move that the pawn could make for one that the king
forbids. In check it says "You are in check, and that does not help." where it does help. With the mouse the same
move asks which piece it should be."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("play/setup")
    player.must_read("Who is to move")
    player.presses("The position as a FEN")
    player.key("Control+a")
    player.types("8/4P1k1/8/8/8/8/8/4K3 w - - 0 1")
    player.presses("Play from here")
    player.waits(1)
    player.presses("White You begin")
    player.waits(2)
    there = player.position().startswith("8/4P1k1/8/8/8/8/8/4K3 w")
    player.must(there, "The game does not begin from the position that was set up.")
    player.presses("Ask the coach")
    player.types("e8")
    player.key("Enter")
    player.waits(1)
    blamed = "leave your king in check" in player.in_sight()
    player.must(not blamed, "A pawn that may become a queen is said to leave the king in check.")
