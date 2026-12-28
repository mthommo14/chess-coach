"""On Progress the player opens "Slipped in the middlegame" and presses "Work on it". A set called "Better quiet moves"
comes, and some of its positions from the player's own games are solved by nothing but a capture. One is 17...Bxh3: the
quiet move 17...Bd7 is refused, and the hint says "Look at everything you can take. One of those captures works."
Whoever trusts the name looks for the wrong thing. _own in training.py takes every puzzle that was made from a mistake
of that kind, and the kind was given by what the player did. Nobody asks what the answer is. This stays when such
mistakes are filed or described in another way: the move that was played and the move that is asked for are two."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("progress/quiet_mistake")
    player.presses("Work on it")
    player.must_read("Better quiet moves")
    made = player.told("/api/puzzle-sets")["sets"][0]
    puzzles = player.told("/api/puzzle-sets/" + made["id"])["puzzles"]
    own = [p for p in puzzles if p["source"] == "mine"]
    player.must(len(own) > 0, "The set on a kind of mistake has no position from the player's own games.")
    answers = [p["acceptable"] or p["solution"][:1] for p in own]
    takes = [moves for moves in answers if all("x" in move["san"] for move in moves)]
    player.must(len(takes) == 0, "The set “Better quiet moves” has positions that only a capture solves.")
