"""On Progress somebody asks "How do you know?" about "Slipped in the middlegame" and points at a game under "Where it
happened". The row says "Level or better all game", and under the board stands "This is where the game turned". No move
turned this game: the server names none. The board shows 8...Rb8, a bad move of the other side, and not where the player
slipped, which is what the page is about. OneMistake.tsx says the sentence of every game in which the slip is not among
its moments, also where `turning_ply` is null and the board just stands at the game's first moment (gameSight in
sights.ts)."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    turned = player.told("/api/games/900000111")["report"]["turning_ply"]
    player.opens("progress/quiet_mistake")
    player.must_read("Where it happened")
    player.scrolls(700)
    player.points_at("Beat sparring_partner_11")
    player.must_read("Level or better all game")
    player.waits(2)
    said = "This is where the game turned" in player.words()
    player.must(turned or not said, "A game that no move turned is said to turn at the move on the board.")
