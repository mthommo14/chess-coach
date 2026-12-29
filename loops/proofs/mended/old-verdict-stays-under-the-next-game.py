"""The player wins a small ending against the computer, presses "Go through it", goes back to the board of the game and
presses "Again". From then on the coach's sheet says "Winning from the start to the end." of the game before, during
the new game and after it. This one ends in stalemate, and the sheet still says it. The sentence that belongs there, "A
draw at move 1. It is stalemate: ...", never comes, so on a wide window nobody says why the game is over. On a phone
the word "Stalemate" stands right over the old sentence. toldBoard in told.ts lets another board of the thread speak
while the one on show has nothing to say, and takes a game against the computer for such a board, also a new one or one
that is over."""

import chess

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("play/setup")
    player.presses("The position as a FEN")
    player.key("Control+a")
    player.types("7k/8/6K1/8/8/8/8/3Q4 w - - 0 1")
    player.key("Enter")
    player.presses("Play from here")
    player.presses("White You begin")
    player.waits(1)
    player.moves("d1d8")
    player.must_read("You won by checkmate at move 1")
    player.presses("Go through it")
    player.waits(6)
    player.must_read("Winning from the start to the end")
    player.presses("The game, You won")
    player.presses("Again")
    player.waits(1)
    player.moves("d1d5")
    player.waits(3)
    player.must(chess.Board(player.position()).is_stalemate(), "The second game did not end in stalemate.")
    old = "Winning from the start to the end" in player.in_sight()
    player.must(not old, "A game that ended in stalemate is told with the words about the won game before it.")
    player.must_read("It is stalemate")
