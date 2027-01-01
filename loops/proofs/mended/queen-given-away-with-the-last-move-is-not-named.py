"""The player takes a pawn with the queen, 3.Qxh7, sees that the rook takes her, and gives up. The review says of the
move: "There was a move that threatened mate. Your win chance went from 48% to 4%." That is not why it was a blunder,
and the queen is not mentioned. With Black's answer in the same game, 3...Rxh7, it says "Lets them win a queen for a
pawn: the rook on h8 guarded h7". Many games end by giving up right after the blunder, so it is missing where it
matters most. _Move in commentary.py reads the answer from the row of the move that came next and has none for the last
one (nxt), and so does punish_line in events.py. So the mistake is also filed as "Slipped in the opening", and with the
answer in the game as "Moved to a losing square"."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = '[Result "0-1"]\n[Termination "Black won by resignation"]\n\n1. e4 e5 2. Qh5 Nc6 3. Qxh7 0-1'
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Lost to Black")
    player.presses("3. queen takes h7, blunder")
    player.waits(1)
    player.must_read("3.Qxh7")
    player.must_read("Your win chance went from")
    named = "win a queen" in player.in_sight()
    player.must(named, "The player left the queen to be taken, and the page gives another reason for the blunder.")
