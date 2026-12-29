"""A pasted game: White is in check from the bishop on g7 and plays 1.Kb3. The page says "1.Rxg7+ was better. It wins
material." The player presses "Try it again" and plays 1.Rxg7+, and right below that it says "Yes. 1.Rxg7+ is an even
trade." It is none: after 1...Kxg7 2.e8=N+ the new knight takes the queen on c7, so White has a bishop and a queen for
a rook. The count is behind at the first quiet point of the line and ahead at the last, `sure` in exchange.py makes 0 of
two that disagree, and _won in commentary.py takes that 0 for a trade of equal pieces."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    fen = "8/p1q1Pkb1/1p6/8/1B6/8/PK6/6R1 w - - 0 1"
    game = f'[SetUp "1"]\n[FEN "{fen}"]\n[Result "0-1"]\n[Termination "Black won by resignation"]\n\n1. Kb3 Qb7 0-1'
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.waits(2)
    player.opens("games")
    player.presses("Lost to Black")
    player.presses("1. king b3, blunder")
    player.presses("Try it again")
    player.moves("g1g7")
    player.must_read("Yes. 1.")
    wins_the_queen = chess.Board("4N3/2q3k1/pp6/8/1B6/8/PK6/8 w - - 0 1").is_legal(chess.Move.from_uci("e8c7"))
    said = "is an even trade" in player.words()
    player.must(not (said and wins_the_queen), "A move that wins the queen for a rook is called an even trade.")
