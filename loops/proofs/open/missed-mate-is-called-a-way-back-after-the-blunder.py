"""Black walks into mate in one on move 2, and the player gives the queen away instead of giving mate. The page says
"One early blunder decided it, then missed one way back. The turn came when you played 3.Qxf7+: your win chance went
from 100% to 7%". There was no way back to miss, because the player was never behind before that move: the blunder and
the missed chance are the same move, and nothing came "then". verdict in classify.py adds these words whenever the
move that turned the game was made at 80% or more, and does not look whether the player had been losing."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    game = (
        '[Result "0-1"]\n[Termination "Black won by resignation"]\n\n1. e4 e5 2. Qh5 Ke7 3. Qxf7+ Kxf7 4. Nf3 Nc6 0-1'
    )
    path = "/api/games/" + player.told("/api/games", pgn=game, side="white", yours=True, result=None)["id"]
    player.opens("games")
    for _ in range(40):
        if not player.told(path)["analysed"]:
            player.waits(3)
    player.opens("games")
    player.presses("Lost to Black")
    player.must_read("You resigned after move 4")
    never_behind = min(move["win"] for move in player.told(path)["moves"][:4]) > 40
    said = "missed one way back" in player.in_sight()
    player.must(not (said and never_behind), "A player who was never behind is said to have missed a way back.")
