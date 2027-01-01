"""A puzzle from the player's own game says "You played 4...Bg4, which let them win a rook and a pawn." The line that
the app shows for it, 5.Be2 Bxe2 6.Qxe2 Nxd5 7.fxe5, takes no rook, and Stockfish puts 4...Bg4 at less than two pawns
for White. explain in puzzles.py counts what is taken along the whole of one long line, in which the queen goes to b7
and a8 at moves 8 and 9. There Black gets as much back, and at move 8 there are better moves for Black. What the best
move wins is held against the score first (exchange.borne_out). What the player's own move gave away is not."""

import re

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    game = '[Result "1-0"]\n\n1. e4 e5 2. Nc3 Nf6 3. f4 d5 4. exd5 Bg4 5. Be2 Bxe2 6. Qxe2 Nxd5 7. fxe5 Nc6 1-0'
    name = player.told("/api/games", pgn=game, side="black", yours=True, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.puzzle(f"mine:{name}:8:safe_move"):
            player.waits(3)
    puzzle = player.puzzle(f"mine:{name}:8:safe_move")
    player.must(puzzle and "4...Bg4" in puzzle["explanation"], "The game has no puzzle about 4...Bg4.")
    rook = re.search(r"4\.\.\.Bg4, which let them win [^.]*\brook\b", puzzle["explanation"])
    small = player.loses(puzzle["fen"], "c8g4") < 25
    player.must(not (rook and small), "A move that costs two pawns is said to have let them win a rook.")
