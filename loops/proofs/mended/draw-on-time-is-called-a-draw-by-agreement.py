"""Somebody pastes a game in which their time ran out against a bare king. That is a draw, and the PGN says so in
Chess.com's words: "Game drawn by timeout vs insufficient material". The page says "A draw by agreement" and "You
agreed a draw after move 3", which nobody did. It has the right sentence, "Time ran out, and it was a draw because the
other side had too few pieces to give mate", and never says it of a pasted game: _ended in pasted.py looks at the last
position and not at what the PGN says. A draw on time from Lichess ("Time forfeit") goes the same way."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "8/8/8/4k3/8/8/R7/4K3 w - - 0 1"]\n[Result "1/2-1/2"]\n'
        '[Termination "Game drawn by timeout vs insufficient material"]\n\n'
        "1. Ra4 Kd5 2. Kd2 Kc5 3. Kd3 Kb5 1/2-1/2"
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Drew with Black")
    player.waits(3)
    player.must_read("Winning, then only drew")
    said = "You agreed a draw" in player.in_sight()
    player.must(not said, "A draw because the time ran out is said to have been agreed.")
    player.must_read("Time ran out")
