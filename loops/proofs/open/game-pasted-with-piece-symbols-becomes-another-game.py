"""Somebody pastes a short draw as a book or a web page prints it, with symbols for the pieces: 2. ♘f3 ♞c6. "Paste a
game" says "A draw, 5 moves", and what comes on the board is a game that nobody played: 2. f3 c6 3. c4 c5, with pawns
in place of the knights and bishops, and 2. f3 is called a mistake. The letters of another language end the same way:
the German Sf3 becomes f3. python-chess leaves out what it cannot read and goes on, and _parse in pasted.py only asks
for its errors. The other window, "Paste a game or a position", is right: "I can read it up to 1...e5. 2.♘f3 is not a
move there." For the same reason 4. 0-0 written with a long dash is left out, and Black's next move is blamed on
White."""

KIND = "wrong board"
DEVICE = "desk"
DARK = False


def proof(player):
    symbols = "1. e4 e5 2. ♘f3 ♞c6 3. ♗c4 ♝c5 4. d3 d6 5. a3 a6 1/2-1/2"
    german = "1. e4 e5 2. Sf3 Sc6 3. Lc4 Lc5 4. d3 d6 5. a3 a6 1/2-1/2"
    for text in (symbols, german):
        player.opens("games")
        player.presses("Add games")
        player.presses("Paste a game")
        player.must_read("or the address of one on Chess.com or Lichess")
        player.types(text)
        player.presses("Go on")
        player.waits(2)
        if "Which one were you?" in player.words():
            player.presses("White")
            player.presses("Look at it")
            player.waits(4)
        refused = "Paste a game" in player.in_sight()
        right = any(name.startswith("2. knight f3") for name in player.names())
        player.must(refused or right, "A pasted game is on the board with pawns in place of its pieces.")
