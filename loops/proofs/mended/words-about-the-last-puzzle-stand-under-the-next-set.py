"""The player skips through a set, lets the last puzzle be shown, and goes on with "Next: 8 mixed puzzles". The talk
says what the new set is, and under it, as the newest words beside its first puzzle, stands "After 17...Nxa1, 18.Qxb2
wins a rook and a knight. ... Look at it once more before you go on.", which is about the last puzzle of the old set.
On a phone it is all that the coach's sheet shows. How the puzzles of the old set ended goes with that set, but this
sentence is kept among the messages of the thread, and entriesOf in coach/messages.ts puts older messages before a new
set only where the coach made that set in one of them."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.presses("Nothing left loose")
    for _ in range(12):
        if "Skip" not in player.names():
            player.waits(1)
    for _ in range(7):
        player.presses("Skip")
        player.waits(1)
    player.presses("Show me")
    player.waits(5)
    said = "Look at it once more" in player.in_sight()
    player.must(said, "The coach says nothing about the puzzle that was shown.")
    player.presses("See how it went")
    player.presses("Next: 8 mixed puzzles")
    for _ in range(12):
        if "Skip" not in player.names():
            player.waits(1)
    player.waits(1)
    player.must("Skip" in player.names(), "The next set does not begin.")
    newest = player.in_sight().split("Which ones is for you to find out.")[-1]
    player.must("Look at it once more" not in newest, "Words about the last puzzle stand under the next set.")
