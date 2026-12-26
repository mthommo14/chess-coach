"""After a puzzle with Black the words say of the move from the game "the game was losing (-2.2)", which is the
player's own count. The number is green as good news, and its tip says "Black is a little better: 69% for Black".
White is better. The page takes every such number as White's, and gives it another colour when the next puzzle has the
other side to move."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.presses("Go through it")
    player.waits(4)
    for _ in range(5):
        player.presses("Next moment")
    player.presses("Puzzles from this game")
    player.waits(3)
    player.moves("e8g8")
    player.must_read("the game was losing")
    player.waits(1)
    player.must("White" in player.tip_of("-2.2"), "The tip of a score calls the side better that is losing.")
