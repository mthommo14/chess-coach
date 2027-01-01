"""A puzzle from the player's own game explains itself in two sentences that cannot both be so: "After 19...Qf2, only
20.Qg7 keeps your advantage. You played 20.Ba4, and you were better." Whoever is better has an advantage, so 20.Ba4
kept it as well, only less of it. explain in puzzles.py takes "keeps your advantage" from the win chance after the best
move, and "only" from the moves that come within five points of it. How the player stood after their own move it says
with the words of standing in words.py, and nothing compares the two. "Keeps the balance" and "about level" meet in the
same way. Of 50 such puzzles from the player's games, four or five say so."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "r2k3r/1pp2p2/p1np3p/3Np3/1P2P1Qq/PB1PP2P/2P3P1/R6K b - - 0 19"]\n[Result "1-0"]\n\n'
        "19... Qf2 20. Ba4 b5 21. Qg7 Kd7 22. Bb3 Raf8 23. a4 Kc8 24. Nf6 1-0"
    )
    name = player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.puzzle(f"mine:{name}:2:safe_move"):
            player.waits(3)
    puzzle = player.puzzle(f"mine:{name}:2:safe_move")
    player.must(puzzle and "20.Ba4" in puzzle["explanation"], "The game has no puzzle about 20.Ba4.")
    only = "only 20.Qg7 keeps your advantage" in puzzle["explanation"]
    better = "20.Ba4, and you were better" in puzzle["explanation"]
    player.must(not (only and better), "One move is said to be the only one that keeps an advantage, and another did.")
