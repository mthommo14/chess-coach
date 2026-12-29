"""On the page "You" somebody without a mouse picks which games count: Tab to "Rapid" and an arrow key to the next one.
Blitz is picked, and the keyboard is nowhere, so the next arrow key does nothing and Bullet cannot be reached. The
group is switched off while the choice is being saved (disabled={busy} in library/you/Known.tsx), and what is switched
off loses the keyboard and does not get it back. The groups on the page "Play" keep it."""

KIND = "focus lost"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("you")
    player.must_read("The games that count")
    player.waits(1)
    for _ in range(60):
        if player.has_focus() != "Rapid":
            player.key("Tab")
    player.must(player.has_focus() == "Rapid", "The keyboard does not get to the speeds.")
    player.key("ArrowRight")
    player.waits(2)
    player.must(player.has_focus() == "Blitz", "After an arrow key on the speeds nothing has the keyboard.")
