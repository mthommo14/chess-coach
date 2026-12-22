from chess_coach import classify, knowledge


def test_every_note_is_well_formed():
    notes = knowledge.notes()
    assert len(notes) >= 40
    assert [p for n in notes.values() for p in knowledge.problems(n)] == []


def test_every_kind_of_mistake_has_a_note():
    for pattern in classify.PATTERNS:
        assert knowledge.search(pattern=pattern), pattern


def test_search_finds_the_note_a_player_would_mean():
    assert knowledge.search("how do I win with a rook and king")[0].topic == "endgames"
    assert "fork" in knowledge.search("knight fork")[0].id
    assert knowledge.search('"; DROP TABLE t; --') is not None  # search text is never a query language
    assert knowledge.search("zzzzqqq") == []


def test_a_note_finds_the_players_own_mistakes_on_it(built):
    from chess_coach import review

    found = review.examples(("mateIn1",), ())
    assert found["count"] == 1 and found["costliest"][0]["you_played"] == "4.Qf3"
    assert found["costliest"][0]["better"] == "Qxf7#"
    assert review.examples(("pawnEndgame",), ("endgame_slip",))["count"] == 0  # the theme decides when there is one
