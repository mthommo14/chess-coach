"""Under Lessons, the step "Win the games you are winning" says "There are 4 games that you were winning and did not
win." There are more: Games says of one of them, a loss with a win chance of 100% at the end, "Lost on time in a winning
position", and of another "Winning, then lost it", and neither is among the four. thrown_away in review.py only counts a
game when one single move of the player took the win chance from 70% or more to 50% or less, and the sentence says it of
all games. A game in which the time ran out, or that was lost in two steps, was won just as much."""

import re

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    games = [g for g in player.told("/api/games?limit=100")["games"] if g["analysed"] and g["outcome"] != "won"]
    best = [player.told("/api/games/" + g["id"])["report"]["best_win"] for g in games]
    winning = [chance for chance in best if chance >= 80]
    player.opens("lessons/step:win-won-games")
    player.must_read("games that you were winning and did not win")
    said = re.search(r"There are (\d+) games that you were winning", player.words())
    player.must(said is not None, "The step does not say how many games were winning and not won.")
    player.must(int(said[1]) >= len(winning), "Games that the player was winning and lost are left out of the count.")
