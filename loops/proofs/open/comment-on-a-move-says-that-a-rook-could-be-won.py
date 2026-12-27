"""In the player's game against sparring_partner_23 the coach's words say "14.Qf3 misses a way to win a rook".
The better move, 14.b4, attacks the knight on c5 and wins no rook: after 14...Na6 15.Bf4 nothing is taken and White
is a pawn's worth better. The puzzles hold what they say is won against Stockfish (_borne_out in puzzles.py). The
words of a move in a game, in commentary.py, are held against nothing."""

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    move = player.told("/api/games/900000123")["moves"][26]
    better = move["best_line"][0]["uci"]
    player.opens("games")
    player.presses("Beat sparring_partner_23")
    player.waits(3)
    player.presses("14. queen f3")
    player.must_read("Your win chance went from")
    said = "misses a way to win a rook" in player.in_sight()
    oversold = said and player.oversold(move["fen_before"], better, "wins a rook")
    player.must(not oversold, "The words of this move say that a rook could be won, and it could not.")
