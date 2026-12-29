"""A pasted game: White plays 1.Bd4 and the queen takes the knight on h4. The page says "1.Bd4 lets them take your
knight on h4 with 1...Qxh4: the bishop on f2 was guarding h4." It was not. The bishop on c5 pinned it to the king on g1,
so taking back on h4 was against the rules, and the knight could be taken for nothing before 1.Bd4 as well. That is the
thing to learn here, and the page teaches the opposite: that the knight was safe. The rule asks which squares the bishop
looks at and not whether it may go there (_left_behind in commentary.py)."""

import chess

KIND = "false chess"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[SetUp "1"]\n[FEN "3q2k1/p4ppp/1p1p4/2b5/7N/2P5/PP1Q1BPP/6K1 w - - 0 1"]\n[Result "0-1"]\n'
        '[Termination "Black won by resignation"]\n\n1. Bd4 Qxh4 0-1'
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.waits(2)
    player.opens("games")
    player.presses("Lost to Black")
    player.presses("1. bishop d4, blunder")
    player.waits(1)
    player.must_read("lets them take your knight on h4")
    taken = chess.Board("6k1/p4ppp/1p1p4/2b5/7q/2P5/PP1Q1BPP/6K1 w - - 0 2")
    could_take_back = taken.is_legal(chess.Move.from_uci("f2h4"))
    said = "was guarding h4" in player.words()
    player.must(could_take_back or not said, "A bishop that is pinned to its king is said to have guarded a knight.")
