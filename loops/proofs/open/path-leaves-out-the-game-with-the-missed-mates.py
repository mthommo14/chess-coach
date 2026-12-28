"""Under Lessons, the step "Finish the attack" gives its reason: "2 of your last 24 analysed games had a checkmate or a
strong check you did not see." The two are the games with a missed check. The one game in which the player missed a
forced mate four times is left out, although it is what the sentence names first; Progress lists it under "Missed a
forced mate". _hand_out in path.py gives each mistake to one step alone, by its theme before its pattern. These mates
were missed in a rook ending, so they went to the step about rook endings. _why then counts what is left for this step
and says it as if it were all. The reason should count every game that had what it names."""

KIND = "says something wrong"
DEVICE = "desk"
DARK = False


def proof(player):
    newest = [g for g in player.told("/api/games?limit=100")["games"] if g["analysed"]][:60]
    mates = [g for g in newest if "missed_mate" in g["patterns"]]
    either = [g for g in newest if "missed_mate" in g["patterns"] or "missed_check" in g["patterns"]]
    player.opens("progress/missed_mate")
    player.must_read("Stockfish had a forced mate for you.")
    player.must(len(mates) > 0 and len(either) > len(mates), "There is no game with a missed mate beside the others.")
    player.opens("lessons/step:finish")
    player.must_read("a checkmate or a strong check you did not see")
    whole = f"{len(either)} of your last {len(newest)} analysed games had a checkmate or a strong check"
    player.must(whole in player.words(), "The reason for the step leaves out games in which a mate was missed.")
