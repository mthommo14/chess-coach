"""What breaks in the browser and on the server can be read later, and says nothing that is private."""

import re

import pytest

from chess_coach import accounts_store, build, cli, config, errors, players, queries, review, state
from chess_coach.coach import tools
from tests.chat_fakes import FakeClient, parse_stream
from tests.hosted import Browser

CODE = re.compile(r"If you report this, send the code ([0-9A-Z]{6})\.$")
PRIVATE = ("alex@example.com", "Why did I lose", "sk-secret", "8/8/8/8/8/8/8/8", "900001")
BROKE = {
    "kind": "TypeError", "page": "games", "build": "0123456789ab-0123456789ab", "at": ["index-0a1b2c.js:3:4567"],
}  # fmt: skip


@pytest.fixture(params=["sqlite", "postgres"])
def client(request, chat_client):
    if request.param == "postgres":
        request.getfixturevalue("shared")
    chat_client._transport.raise_server_exceptions = False
    return chat_client


def breaks(*_, **__):
    try:
        raise KeyError(" ".join(PRIVATE))
    except KeyError as err:
        raise ValueError(" ".join(PRIVATE)) from err


def older(days: float) -> None:
    with state.common() as con:
        con.execute("UPDATE errors SET at = at - ?", (days * errors.DAY,))


def listed(capsys, *args: str) -> str:
    """What the command says, on a computer that is not the hosted copy itself."""
    capsys.readouterr()
    cli.main(["errors", *args])
    return capsys.readouterr().out


def test_an_error_on_the_server_can_be_read_a_day_later(client, monkeypatch, capsys):
    monkeypatch.setattr(review, "review", breaks)
    reply = client.get("/api/games/900001", params={"q": "alex@example.com"})
    assert reply.status_code == 500 and reply.json()["error"]["code"] == "internal"
    [code] = CODE.findall(reply.json()["error"]["message"])
    older(1)
    said = listed(capsys)
    assert said.startswith(f"{code}  on the server: GET /api/games/{{game_id}}, ")
    assert f"version {build.current()}, nobody signed in" in said
    assert "ValueError\n" in said and "KeyError\n" in said and "test_errors:" in said and " breaks\n" in said
    assert not [one for one in (*PRIVATE, str(config.ENGINE_ROOT)) if one in said]


def test_an_error_in_the_browser_can_be_read_a_day_later(client, capsys):
    code = client.post("/api/errors", json=BROKE).json()["code"]
    older(1)
    said = listed(capsys, code.lower())
    assert said.startswith(f"{code}  in the browser, page: games, ")
    assert "version 0123456789ab-0123456789ab, nobody signed in" in said
    assert "TypeError\n" in said and "index-0a1b2c.js:3:4567" in said
    assert "Nothing" in listed(capsys, "000000") and "Nothing" in listed(capsys, "--days", "1")


def test_what_a_browser_should_not_send_is_left_out(client):
    at = [*PRIVATE, *BROKE["at"]] * 8
    sent = {"kind": "alex@example.com", "page": "thread/abc", "build": "sk-secret", "at": at}
    assert client.post("/api/errors", json=sent).status_code == 200
    [one] = errors.read()
    assert (one.place, one.build) == ("board", build.current())
    assert one.what.splitlines() == ["Error", *["  index-0a1b2c.js:3:4567"] * errors.DEEP]


def test_the_same_one_again_has_the_same_code(client, capsys):
    first, second = (client.post("/api/errors", json=BROKE).json()["code"] for _ in range(2))
    other = client.post("/api/errors", json=BROKE | {"page": "puzzles"}).json()["code"]
    assert first == second != other and len(errors.read()) == 2
    assert "page: games, 2 times, last " in listed(capsys, first)


def test_they_go_after_thirty_days(client):
    client.post("/api/errors", json=BROKE)
    older(29.9)
    client.post("/api/errors", json=BROKE | {"page": "puzzles"})
    assert len(errors.read()) == 2
    older(0.2)
    errors.let_go()
    with state.common() as con:
        assert [row[0] for row in con.execute("SELECT place FROM errors").fetchall()] == ["puzzles"]


def test_an_error_while_one_is_kept_reaches_nobody(client, monkeypatch):
    monkeypatch.setattr(queries, "profile", breaks)
    monkeypatch.setattr(errors, "_write", breaks)
    reply = client.get("/api/profile")
    assert reply.status_code == 500
    assert reply.json()["error"] == {"code": "internal", "message": "Something went wrong on the server."}


def test_a_browser_can_tell_an_error_that_could_not_be_kept_from_a_full_day(client, monkeypatch):
    with monkeypatch.context() as away:
        away.setattr(state, "common", breaks)
        reply = client.post("/api/errors", json=BROKE)
    assert (reply.status_code, reply.json()["error"]["code"]) == (503, "unavailable")
    assert not [one for one in PRIVATE if one in reply.text] and errors.read() == []
    monkeypatch.setattr(errors, "MOST", 0)
    reply = client.post("/api/errors", json=BROKE)
    assert (reply.status_code, reply.json()) == (200, {"code": None})
    monkeypatch.setattr(errors, "MOST", 1)
    assert client.post("/api/errors", json=BROKE).json()["code"] == errors.read()[0].code


def test_an_answer_that_breaks_says_its_code(client, monkeypatch):
    monkeypatch.setattr(FakeClient, "query", breaks)
    events = dict(parse_stream(client.post("/api/chat", json={"message": "Why did I lose?"}).text))
    [code] = CODE.findall(events["error"]["message"])
    [one] = errors.read()
    assert (one.code, one.place) == (code, "an answer of the coach")
    assert not [word for word in PRIVATE if word in str(one)]


def test_a_tool_of_the_coach_that_breaks_is_kept(client, monkeypatch):
    monkeypatch.setattr(review, "review", breaks)
    _, ok = tools.run(next(one for one in tools.SPECS if one.name == "review_game"), {"game": "1"}, None, board=True)
    [one] = errors.read()
    assert not ok and one.place == "the coach's tool review_game" and "900001" not in str(one)


# ---------- on the hosted copy ----------


@pytest.fixture
def two(site, resend, sites) -> list[Browser]:
    """Alex and Sam, each with a player."""
    out = []
    for name in ("alex", "sam"):
        browser = Browser(site.app).comes_in(resend, f"{name}@example.com")
        made = browser.post("/api/players", json={"name": name.title(), "level": None})
        browser.headers[players.HEADER] = made.json()["id"]
        browser._transport.raise_server_exceptions = False
        out.append(browser)
    return out


def test_each_says_whose_it_is_by_the_number_of_the_account(site, two, monkeypatch, capsys):
    alex, _ = two
    monkeypatch.setattr(queries, "profile", breaks)
    [on_server] = CODE.findall(alex.get("/api/profile").json()["error"]["message"])
    in_browser = alex.post("/api/errors", json=BROKE).json()["code"]
    signed_out = site.post("/api/errors", json=BROKE).json()["code"]
    number = alex.account().id
    assert {one.code: one.account for one in errors.read()} == {on_server: number, in_browser: number, signed_out: ""}
    monkeypatch.delenv("CHESS_COACH_HOSTED")
    said = listed(capsys)
    assert said.count(f"account {number}") == 2 and "@" not in said


def test_one_account_cannot_fill_the_day_of_another(site, two, monkeypatch):
    def report(browser, line: int) -> str | None:
        return browser.post("/api/errors", json=BROKE | {"at": [f"a.js:{line}:1"]}).json()["code"]

    monkeypatch.setattr(errors, "MOST_OF_ONE", 3)
    monkeypatch.setattr(errors, "MOST", 7)
    alex, sam = two
    assert [bool(report(alex, n)) for n in range(5)] == [True] * 3 + [False] * 2
    assert report(alex, 1), "one that is there already needs no room"
    assert [bool(report(site, n)) for n in range(4)] == [True] * 3 + [False]
    assert [bool(report(sam, n)) for n in range(2)] == [True, False], "all together"
    older(1.01)
    assert report(alex, 9)


def test_they_are_deleted_with_the_account(two, supabase):
    alex, sam = two
    for browser in two:
        browser.post("/api/errors", json=BROKE)
    number = sam.account().id
    assert alex.delete("/api/account").status_code == 200
    assert [one.account for one in errors.read()] == [number]


def test_the_worker_says_whose_games_it_broke_on(two, monkeypatch):
    [player] = two[0].account().players
    monkeypatch.delenv("CHESS_COACH_HOSTED")
    with config.playing_as(player):
        errors.keep(ValueError("x"), "the worker, refresh")
    assert [one.account for one in errors.read()] == [accounts_store.account_of(player.id)]
