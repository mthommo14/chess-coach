"""On a phone or a tablet the player gives a game a name with "More", "Rename" and Enter. The field stays open beside
"Coach" and "Moves", and nothing closes it: neither Enter nor Escape nor a press beside it. Each new name leaves one
more field, and they stand on every other board too, with the name of the first. In coach/Coach.tsx the field and the
button "More" are neighbours with the same key, thread.id, so React loses the field and never takes it away. On a wide
window the field stands elsewhere, and closes."""

KIND = "stuck"
DEVICE = "phone"
DARK = False


def proof(player):
    player.opens("")
    player.moves("e2e4")
    player.waits(2)
    player.presses("More")
    player.presses("Rename")
    player.box("Name of this thread")
    player.types("Train game")
    player.key("Enter")
    player.waits(1)
    player.must("Train game" in player.in_sight(), "The new name stands nowhere.")
    player.must("Name of this thread" not in player.names(), "The field for the name stays open after Enter.")
