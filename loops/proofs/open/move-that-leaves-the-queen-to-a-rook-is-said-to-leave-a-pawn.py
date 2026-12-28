"""In the game against sparring_partner_19 a black rook attacks White's queen. The player tries that move again and
plays 33.Rc1, which leaves her there. The page says "33.Rc1 does nothing about 33...Rxd2, which attacks the pawn on f2.
Your win chance went from 13% to 1%." The rook takes the queen on d2, and that is not said. The line under it knows it:
"The rook takes your queen on d2." The same is so of 21...Rxd5 in the game against sparring_partner_14: "Allows 22.Bxd5,
which attacks the rook on a8", where the bishop has just taken a rook. _new_threat in commentary.py tells what the reply
attacks from its new square and leaves out what it takes there."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("games")
    player.presses("Lost to sparring_partner_19")
    player.waits(3)
    player.presses("33. knight e8, inaccuracy")
    player.waits(1)
    player.presses("Try it again")
    player.waits(1)
    player.moves("e1c1")
    player.must_read("Just trying. Nothing here counts.")
    player.waits(4)
    player.must_read("33.Rc1")
    pawn = "which attacks the pawn on f2" in player.in_sight()
    player.must(not pawn, "A rook takes the queen, and the page says only that it attacks a pawn.")
    player.must_read("queen")
