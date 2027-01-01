"""On a small phone somebody is in a lesson and presses "Ask", to ask about what the coach has just said. The words of
the coach are gone: four lines about the coach who is not signed in, the next step and the text box have all the room."""

KIND = "cut off"
DEVICE = "small phone"
DARK = False


def proof(player):
    player.opens("encyclopedia/first-steps/1-pawn")
    player.presses("Teach me this")
    player.presses("Walk through it together")
    player.must_read("It goes straight")
    player.waits(2)
    player.presses("Show me")
    player.must_read("After that first move")
    player.waits(4)
    player.presses("Ask")
    player.waits(2)
    player.must("After that first" in player.in_sight(), "Nothing of what the coach said can be seen.")
