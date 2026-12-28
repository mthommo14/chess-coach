"""The lesson on the King's Gambit Declined shows Black a trap: 3.fxe5 Qh4+ 4.Ke2, "What do you play?" The answer
4...Qxe4 is checkmate, and the lesson says of it "Yes: 4...Qxe4#. You have your pawn back." It never says that the game
is won. `_idea` in coach/ideas.py asks whether a move takes back the pawn of a gambit (`_pawn_back`) before it looks at
what captions.py says of the move, which is "Checkmate. You win." It leaves mates out for a sacrifice, and not here."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("encyclopedia")
    player.presses("notes in your own words")
    player.types("King's Gambit Declined Classical")
    player.waits(3)
    player.presses("Classical Variation, King's Gambit Declined")
    player.presses("Walk through it together")
    player.waits(4)
    player.presses("Go on")
    player.waits(3)
    player.moves("f8c5")
    for _ in range(20):
        if "A trap, 0% done" not in player.names():
            player.waits(2)
    player.presses("A trap, 0% done")
    player.waits(4)
    player.must_read("looks natural, and it is a mistake")
    player.moves("d8h4")
    player.waits(2)
    player.presses("Go on")
    player.waits(4)
    player.moves("h4e4")
    player.waits(3)
    player.must_read("What do you play?")
    said = player.in_sight().split("What do you play?")[-1].lower()
    player.must("mate" in said and "pawn back" not in said, "The lesson does not say of a checkmate that it is one.")
