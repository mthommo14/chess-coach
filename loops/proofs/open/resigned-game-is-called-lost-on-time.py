"""Somebody pastes a game that they resigned against a player whose name has "time" in it. The PGN says "PrimeTime won
by resignation", which is how Chess.com writes it, and the page says "You lost on time" and "You ran out of time on
move 6". _ended in pasted.py looks for the letters "time" anywhere in that line, before it looks for "resign", so the
name of the winner decides how the game ended. "Sometimes", "Timeless" and "Timea" do the same."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[Result "0-1"]\n[Termination "PrimeTime won by resignation"]\n\n'
        "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. Ng5 Qxg5 5. d3 Qxg2 6. Rf1 Bb4+ 0-1"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Lost to Black")
    player.waits(3)
    player.must_read("The turn came when you played")
    said = "You ran out of time" in player.in_sight()
    player.must(not said, "A game that the player resigned is said to have been lost on time.")
    player.must_read("You resigned after move 6")
