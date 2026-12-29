"""In the lesson about pins the king goes to e7 and the lesson says "The king comes to protect it", of the knight on
e5. From e7 a king does not reach e5, and the rook takes the knight for nothing. The words are in
`engine/src/chess_coach/knowledge/tactics/pin.md`, and the line under them shows a slower way to win it."""

KIND = "false chess"
DEVICE = "laptop"
DARK = False


def proof(player):
    player.opens("encyclopedia/tactics/pin")
    player.presses("Teach me this")
    player.waits(4)
    player.presses("Walk through it together")
    player.waits(4)
    player.moves("a1e1")
    player.waits(4)
    player.presses("Go on")
    player.waits(6)
    says = "The king comes to protect it" in player.in_sight()
    guarded = player.guarded(player.position(), "e5")
    player.must(guarded or not says, "The king is said to protect a knight that it does not reach.")
