"""What somebody with an account of their own may use on the hosted copy: room in the database, the coach's money and
Stockfish's time. The owner has none of these ceilings, and always keeps a part of what everyone shares."""

import json
import random
import string
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import chess
import chess.engine
import psycopg
import pytest

from chess_coach import cache, ceilings, config, migrations, state, stockfish, threads_api, words
from chess_coach.coach import board, engine, explain, plan, tools, walks
from chess_coach.config import Coaching, Player

LONDON = ZoneInfo("Europe/London")
A_CENT = 0.01


@pytest.fixture(params=["sqlite", "postgres"])
def hosted(request, data_dir, monkeypatch):
    """The hosted copy with nobody in it yet. In SQLite too, so that this runs where there is no Postgres."""
    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    if request.param == "postgres":
        return request.getfixturevalue("shared")
    with state.common() as con:
        for step in migrations.MIGRATIONS:
            for sql in migrations.statements(step.hosted_once):
                con.execute(sql)


@pytest.fixture
def in_postgres(shared, data_dir, monkeypatch):
    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    return shared


def person(name: str, account: str | None = None) -> Player:
    """Somebody with an account, and their player. With `account` it is another player of that one."""
    who = Player(f"p{name}", "", None, config.shared_dir() / "players" / name, Coaching(time_zone=LONDON), None, True)
    with state.common() as con:
        if account is None:
            account = f"a{name}"
            con.execute("INSERT INTO accounts (id, email, created_at, signed_in_at, seen_at) VALUES (?, ?, 1, 1, 1)",
                        (account, f"{name}@example.com"))  # fmt: skip
        con.execute("INSERT INTO account_players (id, account_id, username, time_zone, time_class, created_at) "
                    "VALUES (?, ?, '', 'Europe/London', 'rapid', 1)", (who.id, account))  # fmt: skip
    return who


# ---------- new players ----------


def test_twenty_new_players_at_once_do_not_hold_up_somebody_who_is_here(in_postgres):
    here = Player("phere", "", None, Path("nowhere"), added_here=True)
    with config.playing_as(here):
        state.attempts()
    waited, over = [], threading.Event()

    def play_on() -> None:
        with config.playing_as(here):
            while not over.is_set():
                began = time.monotonic()
                state.record_attempt("lichess:a", "solved", True, 0, 0, 900, None)
                waited.append(time.monotonic() - began)

    def arrive(n: int) -> None:
        with config.playing_as(Player(f"pnew{n}", "", None, Path("nowhere"), added_here=True)):
            assert state.attempts() == []

    playing = threading.Thread(target=play_on)
    playing.start()
    began = time.monotonic()
    try:
        with ThreadPoolExecutor(20) as pool:
            list(pool.map(arrive, range(20)))
    finally:
        took = time.monotonic() - began
        over.set()
        playing.join()
    # Measured against the arrivals, because a busy computer slows both. With a connection to themselves the player
    # writes more than 30 times for each arrival, and with one for everybody about once.
    assert max(waited) < took / 2, f"{max(waited):.2f} of {took:.2f} s"
    assert len(waited) > 2 * 20


def test_each_schema_has_a_lock_of_its_own(in_postgres):
    one, other = (Player(name, "", None, Path("nowhere"), added_here=True) for name in ("pone", "pother"))
    for who in (one, other):
        with config.playing_as(who):
            state.attempts()
    done = []

    def write(who: Player) -> None:
        with config.playing_as(who):
            state.keep_thread("t_1", 0, "{}", 1.0, 100)
        done.append(who.id)

    with config.playing_as(one), state.connect() as con:
        con.begin_exclusive()
        theirs, own = (threading.Thread(target=write, args=(who,)) for who in (other, one))
        own.start()
        theirs.start()
        theirs.join(60)
        assert done == ["pother"]
    own.join(60)
    assert done == ["pother", "pone"]


# ---------- 20 MB for each player ----------


def test_what_a_player_keeps_is_measured_near_enough_and_shrinks_when_something_goes(in_postgres):
    with config.playing_as(person("one")):
        with state.connect() as con:
            assert con.kept_bytes() == 0
        noise = "".join(random.Random(1).choices(string.printable[:94], k=200_000))  # nothing to press together
        for n in range(5):
            state.keep_thread(f"t_{n}", 0, json.dumps({"text": noise[n:]}), 1.0, 100)
        with state.connect() as con:
            con.executemany(
                "INSERT INTO attempts (set_id, puzzle_id, result, first_try, mistakes, hints, ms, created_at, write_id)"
                " VALUES (?, ?, 'solved', 1, 0, 0, 900, ?, ?)",
                [("set_01JFZ3M0XK0123456789ABCDEF", f"lichess:{n:05}", state.now_iso(), f"att_{n:030}")
                 for n in range(5000)],
            )  # fmt: skip
            told = con.kept_bytes()
            sizes = "SELECT sum(pg_total_relation_size(oid)) FROM pg_class WHERE relname IN ('threads', 'attempts')"
            assert 0.7 < told / float(con.execute(f"{sizes} AND relkind = 'r' AND relnamespace = "
                                                  "current_schema()::regnamespace").fetchone()[0]) < 1.4  # fmt: skip
        state.delete_thread("t_0")
        with state.connect() as con:
            assert con.kept_bytes() < told - 50_000


@pytest.fixture
def full(chat_client, in_postgres, monkeypatch):
    """The app for a player with an account who has reached the ceiling, which is a low one here. The sign-in, which is
    not what this is about, is left out."""
    monkeypatch.delenv("CHESS_COACH_HOSTED")
    monkeypatch.setattr(state, "is_an_accounts", lambda: True)
    monkeypatch.setattr(state, "MOST_KEPT_BYTES", 3000)
    keep = {"rev": 0, "age": 0, "thread": {"text": "abcdefgh" * 40}}
    for n in range(20):
        answer = chat_client.put(f"/api/threads/t_{n}", json=keep)
        if answer.status_code != 200:
            return chat_client, n, answer
    raise AssertionError("it is never full")


def test_a_player_who_is_full_is_told_so_and_can_still_read_shorten_and_delete(full):
    client, count, refused = full
    assert count >= 3 and refused.status_code == 413
    error = refused.json()["error"]
    assert error["code"] == "full" and "20 MB" not in error["message"] and "Delete" in error["message"]

    assert len(client.get("/api/threads").json()["threads"]) == count
    longer = {"rev": 1, "age": 0, "thread": {"text": "abcdefgh" * 41}}
    assert client.put("/api/threads/t_0", json=longer).status_code == 413
    shorter = {"rev": 1, "age": 0, "thread": {"text": "abc"}}
    assert client.put("/api/threads/t_0", json=shorter).status_code == 200
    for n in range(1, count):
        assert client.delete(f"/api/threads/t_{n}").status_code == 200
    assert client.put("/api/threads/t_new", json={"rev": 0, "age": 0, "thread": {}}).status_code == 200


def test_everything_that_would_add_to_it_is_refused(full):
    client, *_ = full
    lesson = {"title": "T", "opening": {"name": "n", "eco": "C50"}, "side": "white", "intro": "", "lines": [],
              "links": []}  # fmt: skip
    for add in (
        lambda: state.create_set("Forks", "why", []), lambda: state.add_to_set("set_1", 0, {"id": "lichess:a"}),
        lambda: state.record_attempt("lichess:a", "solved", True, 0, 0, 900, None),
        lambda: state.add_puzzle_mistake("set_1", "lichess:a"), lambda: state.add_chat_turn("s1", "Hello", None),
        lambda: state.create_lesson("les_1", lesson, None, None), lambda: state.record_drill("les_1", "l1", 0, True),
        lambda: state.add_memory("goal", "x"), lambda: state.keep_plan("x", "{}"),
        lambda: state.add_simulation("fen", "white", 3, None, None), lambda: state.add_walk(None, {}, {}),
        lambda: state.keep_simulation("sim_1", "fen", "white", 3, ["e2e4"], None),
    ):  # fmt: skip
        with pytest.raises(state.FullError):
            add()
    assert not {t: n for t, n in state.counts().items() if n and t != "threads"}

    asked = client.post("/api/chat", json={"session_id": None, "message": "Hello"})
    assert asked.status_code == 413 and asked.json()["error"]["code"] == "full"
    assert client.get("/api/chats").json()["chats"] == []
    assert client.get("/api/profile").status_code == 200


def test_an_answer_that_has_begun_is_kept(full, monkeypatch):
    monkeypatch.setattr(state, "MOST_KEPT_BYTES", 10**9)
    turn = state.add_chat_turn("s1", "Hello", None)
    monkeypatch.setattr(state, "MOST_KEPT_BYTES", 1)
    state.save_board_event({"id": "b1", "kind": "line"}, "s1")
    state.end_chat_turn(turn, "done", [{"event": "text_delta", "data": {"text": "Hi."}}])
    assert state.chat_turns("s1")[0]["status"] == "done"


def test_a_tool_of_the_coach_says_so_too(full):
    spec = next(s for s in tools.specs("mcp") if s.name == "remember")
    told, ok = tools.call(spec, {"kind": "goal", "text": "Reach 1500"}, None)
    assert not ok and "Delete" in told["error"]


def test_the_owner_has_no_ceiling(in_postgres, monkeypatch):
    monkeypatch.setattr(state, "MOST_KEPT_BYTES", 1)
    from_the_settings = Player("friend", "", None, Path("nowhere"))
    for who in (None, from_the_settings):
        with config.playing_as(who):
            for n in range(3):
                assert state.keep_thread(f"t_{n}", 0, "{}", 1.0, threads_api.MOST)[0] == n + 1


# ---------- the coach's money ----------


def ask(who: Player | None, usd: float = A_CENT, limit: float = 0.25) -> str:
    """What a call that costs that much is told, or "" when it can be made."""
    with config.playing_as(who):
        try:
            state.reserve_spend(usd, limit)
        except state.OverBudgetError as err:
            return str(err)
    return ""


def spent_before(who: Player, usd: float, days: int) -> None:
    """They have used that much on a day that is so long ago."""
    with config.playing_as(who):
        state.add_spend(usd)
    with state.common() as con:
        con.execute("UPDATE model_spend SET created_at = ? WHERE id = (SELECT max(id) FROM model_spend)",
                    (state.iso(datetime.now(UTC) - timedelta(days)),))  # fmt: skip


def test_twelve_calls_at_once_stop_at_the_ceiling_of_the_account(hosted):
    alex = person("alex")
    with ThreadPoolExecutor(12) as pool:
        told = list(pool.map(lambda _: ask(alex), range(12)))
    assert told.count("") == 3
    assert {t for t in told if t} == {
        f"You have used your part of the coach for today. It is back {words.moment(ceilings.midnight(), LONDON)}."
    }
    assert state_spent() == pytest.approx(0.03)


def state_spent() -> float:
    with config.playing_as(None):
        return state.spent_today()


def test_what_a_call_did_not_cost_can_be_used_again(hosted):
    alex = person("alex")
    for _ in range(20):
        with config.playing_as(alex):
            state.settle_spend(state.reserve_spend(A_CENT, 0.25), 0.001)
    assert state_spent() == pytest.approx(0.02)
    assert ask(alex) == "" and ask(alex) != ""


def test_everyone_else_together_leaves_the_owner_a_part(hosted):
    people = [person(f"n{n}") for n in range(5)]
    with ThreadPoolExecutor(8) as pool:
        told = list(pool.map(ask, [who for who in people for _ in range(3)]))
    assert told.count("") == 10
    assert ask(person("new")).startswith("Everyone here together has used up the coach for today. It is back ")
    assert [ask(None) for _ in range(16)].count("") == 15  # of the 25 cents
    assert ask(None).startswith("The coach has used up today's budget. It is back ")


def test_with_a_small_limit_for_the_day_they_leave_the_same_part_of_it(hosted):
    people = [person(f"n{n}") for n in range(4)]
    assert [ask(who, limit=0.05) for who in people].count("") == 2
    assert [ask(None, limit=0.05) for _ in range(4)].count("") == 3


def test_a_month_has_a_ceiling_too_and_says_when_there_is_room_again(hosted):
    alex = person("alex")
    for days in range(1, 11):
        spent_before(alex, 0.02, 30 - days)  # 29 to 20 days ago
    when = words.moment(ceilings.midnight(1), LONDON)
    assert ask(alex) == f"You have used your part of the coach for 30 days. It is back {when}."
    spent_before(alex, 0.05, 3)
    when = words.moment(ceilings.midnight(3), LONDON)  # the first three days have gone from the 30 by then
    assert ask(alex) == f"You have used your part of the coach for 30 days. It is back {when}."


def test_what_is_older_than_a_month_does_not_count(hosted):
    alex = person("alex")
    spent_before(alex, 5.0, 30)
    assert ask(alex) == ""


def test_everyone_else_together_has_a_ceiling_for_the_month(hosted):
    for n in range(10):
        spent_before(person(f"n{n}"), 0.15, 2)
    told = ask(person("new"))
    assert told.startswith("Everyone here together has used up the coach for 30 days. It is back on ")
    assert ask(None) == ""


def test_another_player_of_the_account_does_not_start_it_again(hosted):
    alex = person("alex")
    assert [ask(alex) for _ in range(3)] == [""] * 3
    assert ask(person("alextwo", account="aalex")) != ""


def test_what_an_account_used_still_counts_for_all_when_it_is_deleted(hosted):
    alex = person("alex")
    assert [ask(alex) for _ in range(3)] == [""] * 3
    with state.common() as con:
        con.execute("DELETE FROM account_players")
        con.execute("DELETE FROM accounts")
    people = [person(f"n{n}") for n in range(8)]
    assert [ask(who) for who in people].count("") == 7


def test_a_chat_is_told_until_when(chat_client, monkeypatch):
    from chess_coach.coach import openrouter
    from tests.chat_fakes import parse_stream

    def spent(*_):
        raise state.OverBudgetError("You have used your part of the coach for today.", ceilings.midnight(), LONDON)

    monkeypatch.setenv("CHESS_COACH_PROVIDER", "openrouter")
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    monkeypatch.setattr(state, "reserve_spend", spent)
    assert openrouter.enabled()
    reply = chat_client.post("/api/chat", json={"session_id": None, "message": "How do I get better at chess?"})
    error = dict(parse_stream(reply.text))["error"]
    assert error["code"] == "unavailable" and error["message"].startswith("You have used your part")
    assert error["retry_at"] == state.iso(ceilings.midnight())


# ---------- Stockfish on the server ----------

DEEP = chess.engine.Limit(depth=14)


@pytest.fixture
def searches(monkeypatch):
    """How long each search takes, on a clock that only they move. Returns the positions that were searched."""
    asked, clock = [], [1000.0]

    def analyse(self, b, limit, multipv=None, **_):
        asked.append(b.fen())
        clock[0] += 25.0
        found = {"score": chess.engine.PovScore(chess.engine.Cp(20), chess.WHITE), "pv": [next(iter(b.legal_moves))]}
        found |= {"depth": 14}
        return [found] if multipv else found

    class Clock:
        monotonic = staticmethod(lambda: clock[0])

    monkeypatch.setattr(stockfish.Engine, "analyse", analyse)
    monkeypatch.setattr(engine, "time", Clock)
    return asked


def look(who: Player | None) -> str:
    with config.playing_as(who):
        try:
            engine.analyse(chess.Board(), DEEP)
        except engine.RestingError as err:
            return str(err)
    return ""


def test_an_account_has_so_many_seconds_of_stockfish_a_day(hosted, searches):
    alex, sam = person("alex"), person("sam")
    assert [look(alex) for _ in range(3)] == [""] * 3  # 25, 50 and 75 seconds: one that has begun goes to its end
    when = words.moment(ceilings.midnight(), LONDON)
    assert look(alex) == (
        f"Stockfish on this site has thought as long as it can today for you. It is back {when}. Reviews, puzzles and "
        "games still work."
    )
    assert len(searches) == 3 and look(sam) == "" and look(None) == ""
    assert look(person("alextwo", account="aalex")) != ""
    with state.common() as con:  # it is another day
        con.execute("UPDATE engine_use SET day = '2020-01-01'")
    assert look(alex) == ""
    with state.common() as con:
        assert con.execute("SELECT count(*) FROM engine_use").fetchone()[0] == 1  # the old ones are gone


def test_everyone_else_together_leaves_the_owner_a_part_of_stockfish(hosted, searches):
    told = [look(person(f"n{n}")) for n in range(9)]
    assert told[:8] == [""] * 8 and "today for everyone here together" in told[8]
    owners = [look(None) for _ in range(5)]
    assert owners[:4] == [""] * 4 and "Stockfish on this site has thought as long as it can today" in owners[4]
    assert len(searches) == 12  # 300 seconds, and nobody gets more


def test_what_stockfish_has_found_before_is_given_also_when_it_rests(hosted, searches, monkeypatch):
    alex = person("alex")
    found = [{"score": chess.engine.PovScore(chess.engine.Cp(33), chess.WHITE), "pv": [chess.Move.from_uci("e2e4")]}]
    monkeypatch.setattr(cache, "_on", True)
    asked = cache.question(stockfish.SEARCHED_BY, chess.Board(), DEEP)
    with config.playing_as(alex):
        state.note_engine("aalex", 100)
        assert look(alex) != ""
        cache.keep(asked, DEEP, [found[0] | {"depth": 14}])
        assert engine.analyse(chess.Board(), DEEP)["score"] == found[0]["score"] and searches == []


def test_a_search_that_cannot_be_counted_is_still_given(hosted, searches, monkeypatch):
    def away(*_):
        raise psycopg.OperationalError

    monkeypatch.setattr(state, "note_engine", away)
    assert look(person("alex")) == ""


def test_the_owners_own_computer_counts_nothing(data_dir, searches, monkeypatch):
    monkeypatch.setattr(state, "engine_use", None)
    assert look(None) == ""


def test_two_searches_side_by_side_are_both_counted_for_whoever_asked(hosted, searches):
    """They run in threads of their own, which know nobody unless they are told."""
    explain._searched.cache_clear()
    alex, start = person("alex"), chess.Board()
    line = [chess.Move.from_uci(uci) for uci in ("e2e4", "e7e5", "g1f3")]
    with config.playing_as(alex):
        assert explain.that_hold(start, [(20, line[:2]), (20, line)])
        assert state.engine_use("aalex")[0] == 50.0
    explain._searched.cache_clear()


def test_stockfish_rests_for_whoever_asked_first_and_not_for_who_waits_with_them(monkeypatch, somebody_waits):
    """Two people look at the same position at the same moment, and one of them has used up their part."""
    begun, go_on, calls = threading.Event(), threading.Event(), []

    def analyse(b, limit):
        calls.append(1)
        if len(calls) > 1:
            return {"score": "found"}
        begun.set()
        go_on.wait(60)
        raise engine.RestingError("you")

    monkeypatch.setattr(engine, "analyse", analyse)
    found, fen = explain._Searches(8), chess.STARTING_FEN
    with ThreadPoolExecutor(2) as pool:
        first = pool.submit(found, fen, 18)
        begun.wait(60)
        second = pool.submit(found, fen, 18)
        assert somebody_waits.wait(60)
        go_on.set()
        assert second.result(60) == {"score": "found"}
        with pytest.raises(engine.RestingError):
            first.result(60)


@pytest.fixture
def resting(stockfish, monkeypatch):
    def rests(*_, **__):
        raise engine.RestingError("you")

    monkeypatch.setattr(engine, "analyse", rests)


def test_the_page_is_told_what_rests_and_until_when(resting, chat_client):
    answer = chat_client.post("/api/wrong-move", json={"fen": chess.STARTING_FEN, "move": "g2g4"})
    error = answer.json()["error"]
    assert answer.status_code == 503 and error["code"] == "unavailable"
    assert "It is back " in error["message"] and error["retry_at"] == state.iso(ceilings.midnight())
    for path in ("profile", "games", "puzzle-sets", "progress", "lessons"):
        assert chat_client.get(f"/api/{path}").status_code == 200


def test_the_coach_is_told_too_and_goes_on(resting):
    spec = next(s for s in tools.specs("mcp") if s.name == "analyse_position")
    told, ok = tools.call(spec, {"fen": chess.STARTING_FEN}, None)
    assert not ok and "Stockfish on this site has thought as long as it can today" in told["error"]


def test_a_lesson_made_while_it_rests_ends_with_the_moves_and_says_why(resting):
    walk = walks.start(plan.of_opening(plan.find_opening("Caro-Kann Test Variation")), "watch", "s1")
    for thread in list(walks._working.values()):
        thread.join()
    while walk["status"] != "done":
        walk = walks.go(walk["id"], "next")
    assert walk["says"].endswith(plan.RESTED)


def test_a_move_that_nobody_could_look_at_is_not_called_wrong(resting):
    walk = walks.start(plan.of_opening(plan.find_opening("Caro-Kann Test Variation")), "you_play", "s1")
    b = chess.Board(walk["board"]["fen"])
    here = walks._Here(walks._load(walk["id"]))
    b = here.board(here.step.end)
    other = next(m for m in b.legal_moves if m != here.answer)
    found = walks.attempt(walk["id"], other.uci())
    assert found["result"] == "good" and "It is back " in found["says"]
    assert board.parse_move(b, other.uci()) == other


# ---------- when it is back ----------


def test_a_time_is_told_by_the_clock_of_whoever_reads_it():
    now = datetime(2026, 12, 27, 1, 0, tzinfo=UTC)
    perth, midnight = ZoneInfo("Australia/Perth"), datetime(2026, 12, 28, tzinfo=UTC)
    assert words.day_and_clock(midnight, perth, now) == ("tomorrow", "8:00 am")
    assert words.day_and_clock(midnight, perth, now + timedelta(hours=16)) == ("", "8:00 am")
    assert words.day_and_clock(midnight, ZoneInfo("America/New_York"), now) == ("tomorrow", "7:00 pm")
    assert words.day_and_clock(midnight + timedelta(3), LONDON, now) == ("Thursday", "12:00 am")
    assert words.day_and_clock(midnight + timedelta(20), LONDON, now) == ("17 January", "12:00 am")
    assert words.moment(datetime.now(UTC) + timedelta(20), LONDON).startswith("on ")
