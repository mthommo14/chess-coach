"""Somebody pastes the Opera Game of Paris, whose PGN says "1858.??.??": the day is not known. The list says that it
was played on 1 Jan 1858. The window in which it was pasted leaves such a day out, because "a day that is only half
known" is nothing to show (add.ts), and an old club game with only its month gets the first of that month in the same
way. _when in pasted.py puts a 1 where the PGN has question marks, and the list cannot tell it from a day that
somebody wrote down."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[Event "Paris"]\n[Date "1858.??.??"]\n[White "Sam"]\n[Black "example_friend"]\n[Result "1-0"]\n\n'
        "1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 "
        "10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=False, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Which games")
    player.presses("Stockfish and others")
    player.must_read("Sam against example_friend")
    player.must("1 Jan 1858" not in player.words(), "A game that names only its year is said to be from 1 January.")
    player.must_read("1858")
