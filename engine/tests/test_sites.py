"""What is asked of Chess.com and Lichess, how politely, and what is made of the answers."""

import json
from concurrent.futures import ThreadPoolExecutor

import pytest

from chess_coach import accounts, analyse, collect, config, endpoints, lichess, lock
from tests.sites_fake import chess_com_game, lichess_game, pgn

NOW = 1_797_000_000
DAY = 86_400


@pytest.fixture
def slept(monkeypatch):
    pauses = []
    monkeypatch.setattr(endpoints.time, "sleep", pauses.append)
    return pauses


# ---------- politeness ----------


def test_a_request_says_what_it_is_and_nothing_about_anybody(sites):
    sites.chess_com["example_friend"] = []
    accounts.look_up(config.CHESS_COM, "example_friend")
    assert {h["User-agent"] for h in sites.headers} == {"chess-coach (personal use)"}
    assert not {"Authorization", "Cookie", "From", "Referer"} & {k for h in sites.headers for k in h}


def test_one_request_at_a_time_to_a_site_and_the_other_site_does_not_wait(sites, monkeypatch):
    sites.chess_com["example_friend"] = []
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda _: endpoints.get(endpoints.profile("example_friend"), at_once=True), range(12)))
    assert len(sites.asked) == 12 and sites.most_at_once == 1

    monkeypatch.setattr(endpoints, "AT_ONCE", 0.05)
    sites.lichess["example_friend"] = []
    with lock.request_to("Chess.com", 0):
        assert endpoints.get(endpoints.lichess_profile("example_friend"), at_once=True)["id"] == "example_friend"
        with pytest.raises(endpoints.SlowDownError, match="too many requests"):
            endpoints.get(endpoints.profile("example_friend"), at_once=True)


def test_work_in_the_background_waits_a_minute_after_a_429(sites, slept):
    sites.chess_com["example_friend"] = []
    sites.refuse = [429, 429]
    assert endpoints.get(endpoints.profile("example_friend"))["username"] == "example_friend"
    assert slept == [60, 120] and len(sites.asked) == 3
    sites.refuse = [429] * 9
    with pytest.raises(endpoints.SlowDownError):
        endpoints.get(endpoints.profile("example_friend"))
    assert len(sites.asked) == 6  # and it gives up, so a site that is busy is not asked for ever


def test_somebody_who_waits_is_told_at_once(sites, slept):
    sites.refuse = [429]
    with pytest.raises(endpoints.SlowDownError, match="Lichess is getting too many requests from here"):
        endpoints.get(endpoints.lichess_profile("example_friend"), at_once=True)
    assert slept == [] and len(sites.asked) == 1


def test_after_a_429_the_site_is_left_alone_for_a_minute_whoever_asks(sites, slept, monkeypatch):
    now = [1_800_000_000.0]
    monkeypatch.setattr(endpoints.time, "time", lambda: now[0])
    sites.lichess["example_friend"] = sites.chess_com["example_friend"] = []
    sites.refuse = [429]
    for _ in range(3):  # pressing the button again
        with pytest.raises(endpoints.SlowDownError):
            endpoints.get(endpoints.lichess_profile("example_friend"), at_once=True)
    assert len(sites.asked) == 1
    assert endpoints.get(endpoints.profile("example_friend"), at_once=True)  # the other site is not meant
    now[0] += 20
    assert endpoints.get(endpoints.lichess_profile("example_friend"))  # a job waits for the rest of it
    assert slept == [40]
    now[0] += 41
    assert endpoints.get(endpoints.lichess_profile("example_friend"), at_once=True)


def test_a_site_that_is_down_is_told_in_words(sites, monkeypatch):
    sites.refuse = [502]
    with pytest.raises(endpoints.SiteError, match=r"Chess\.com could not answer just now"):
        endpoints.get(endpoints.profile("example_friend"))

    def nothing(*_, **__):
        raise TimeoutError

    monkeypatch.setattr(endpoints.urllib.request, "urlopen", nothing)
    with pytest.raises(endpoints.SiteError, match=r"Chess\.com could not be reached"):
        endpoints.get(endpoints.profile("example_friend"))


# ---------- accounts ----------


@pytest.mark.parametrize("text", [
    "example_friend", " Example_Friend ", "@example_friend", "https://www.chess.com/member/Example_Friend",
    "chess.com/member/example_friend?x=1", "https://lichess.org/@/Example_Friend/all",
])  # fmt: skip
def test_a_username_is_found_in_what_people_paste(text):
    assert accounts.username_from(text) == "example_friend"


@pytest.mark.parametrize("text", ["", "a", "two words", "../../etc", "name/games", "x" * 60, "näme"])
def test_what_cannot_be_a_username_is_never_sent(sites, text):
    with pytest.raises(accounts.AccountError, match="cannot be a username"):
        accounts.look_up(config.CHESS_COM, text)
    assert sites.asked == []


def test_an_account_shows_its_ratings_and_the_level_they_give(sites):
    sites.chess_com["example_friend"] = []
    found = accounts.look_up(config.CHESS_COM, "Example_Friend")
    assert found.username == "example_friend" and found.joined_at == "2020-09-13T12:26:40Z"
    assert found.ratings == {"rapid": 1134, "blitz": None, "bullet": None, "daily": None} and found.level() == "club"
    sites.rapid = None
    assert accounts.look_up(config.CHESS_COM, "example_friend").level() is None


def test_a_lichess_rating_nobody_played_for_is_left_out_and_the_scale_is_brought_down(sites):
    sites.lichess["example_friend"] = []
    found = accounts.look_up(config.LICHESS, "example_friend")
    assert found.ratings["rapid"] is None and found.ratings["blitz"] == 1500
    assert found.level() == "club"  # 1250 on Chess.com's scale


def test_nobody_by_that_name_and_a_closed_account(sites):
    with pytest.raises(accounts.NoAccountError, match=r"no player called example_friend on Chess\.com"):
        accounts.look_up(config.CHESS_COM, "example_friend")
    sites.chess_com["example_friend"], sites.closed = [], {"example_friend"}
    with pytest.raises(accounts.AccountError, match="is closed"):
        accounts.look_up(config.CHESS_COM, "example_friend")


# ---------- fetching ----------


def _here() -> list[str]:
    return sorted(p.stem for p in (config.raw_dir() / "games").glob("*.json"))


def test_a_new_player_starts_with_the_newest_games(sites, data_dir, monkeypatch):
    monkeypatch.setattr(collect, "ENOUGH", 3)
    games = [chess_com_game(1000 + i, "Example_Player", "opp", NOW - i * 20 * DAY) for i in range(10)]
    sites.chess_com["example_player"] = games
    collect.run()
    first = _here()
    config.parquet_dir().mkdir()
    built = analyse.build_games()
    assert 3 <= built.height < 10 and "1000" in set(built["game_id"])

    collect.run()  # the months before the first fetch are still left alone
    assert _here() == first
    collect.run(refetch_all=True)
    assert len(_here()) > len(first) and analyse.build_games().height == 10


def test_a_first_fetch_that_was_cut_short_has_no_gap(sites, data_dir, slept, monkeypatch):
    games = [chess_com_game(1000 + i, "Example_Player", "opp", NOW - i * 31 * DAY) for i in range(5)]
    sites.chess_com["example_player"] = games
    sites.refuse = [200, 200, 200, 200, 200, 502]
    with pytest.raises(endpoints.SiteError):
        collect.run()
    assert len(_here()) == 2
    collect.run()
    assert len(_here()) == 5  # it went on where it was


@pytest.fixture
def on_lichess(sites, data_dir):
    from chess_coach.config import Player

    who = Player("p1", "example_friend", "Sam", data_dir / "players" / "p1", site=config.LICHESS, added_here=True)
    with config.playing_as(who):
        yield sites


def test_games_from_lichess_end_up_like_the_others(on_lichess):
    drawn = pgn("1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8", "Opp", "Example_Friend", "1/2-1/2")
    on_lichess.lichess["example_friend"] = [
        lichess_game("aaaaaaaa", "Example_Friend", "Opp", NOW),
        lichess_game("bbbbbbbb", "Opp", "Example_Friend", NOW - 9, status="outoftime", speed="classical"),
        lichess_game("cccccccc", "Opp", "Example_Friend", NOW - 8, status="draw", winner=None, pgn=drawn),
        lichess_game("dddddddd", "Example_Friend", "Opp", NOW - 7, variant="atomic"),
        lichess_game("eeeeeeee", "Example_Friend", "Opp", NOW - 6, status="aborted", moves=""),
    ]
    collect.run()
    config.parquet_dir().mkdir(parents=True)
    rows = {g["game_id"]: g for g in analyse.build_games().to_dicts()}
    assert set(rows) == {"aaaaaaaa", "bbbbbbbb", "cccccccc", "dddddddd"}
    won, lost, drew = rows["aaaaaaaa"], rows["bbbbbbbb"], rows["cccccccc"]
    assert (won["outcome"], won["opp_result"], won["time_class"], won["inc_s"]) == ("W", "resigned", "blitz", 3)
    assert won["url"] == "https://lichess.org/aaaaaaaa" and won["opening"] == "Kings Pawn Game" and won["eco"] == "C20"
    assert (lost["outcome"], lost["my_result"], lost["time_class"], lost["my_color"]) == ("L", "timeout", "rapid", "b")
    assert (drew["outcome"], drew["my_result"]) == ("D", "repetition")
    assert rows["dddddddd"]["rules"] == "atomic"
    assert json.loads((config.raw_dir() / "stats.json").read_text())["chess_blitz"]["last"]["rating"] == 1500


def test_lichess_is_asked_only_for_what_is_new(on_lichess):
    on_lichess.lichess["example_friend"] = [lichess_game("aaaaaaaa", "Example_Friend", "Opp", NOW - 90 * DAY)]
    collect.run()
    on_lichess.lichess["example_friend"] = [lichess_game("bbbbbbbb", "Example_Friend", "Opp", NOW)]
    collect.run()
    config.parquet_dir().mkdir(parents=True)
    assert set(analyse.build_games()["game_id"]) == {"aaaaaaaa", "bbbbbbbb"}


@pytest.mark.parametrize(("speed", "clock", "days", "expected"), [
    ("bullet", {"initial": 60, "increment": 0}, None, ("bullet", "60")),
    ("ultraBullet", {"initial": 15, "increment": 0}, None, ("bullet", "15")),
    ("correspondence", None, 3, ("daily", "1/259200")),
    ("correspondence", None, None, ("daily", "1/1209600")),
])  # fmt: skip
def test_the_kinds_of_game_on_lichess(speed, clock, days, expected):
    found = lichess_game("aaaaaaaa", "A", "B", NOW, speed=speed) | {"clock": clock}
    made = lichess.game(found | ({"daysPerTurn": days} if days else {}))
    assert (made["time_class"], made["time_control"]) == expected


def test_a_game_against_the_computer_or_a_guest():
    found = lichess_game("aaaaaaaa", "A", "B", NOW)
    found["players"] = {"white": {"aiLevel": 3}, "black": {}}
    made = lichess.game(found)
    assert (made["white"]["username"], made["black"]["username"]) == ("Stockfish level 3", "Anonymous")
