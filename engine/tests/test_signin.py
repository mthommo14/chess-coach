"""Signing in to the hosted copy, and that nothing is answered without it."""

import asyncio
import json
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from chess_coach import config, jobs, migrations, published, signin, state
from tests.supabase_fake import CODE, OWNER

SITE = "https://chess.example"
ENOUGH = 1.5  # seconds before a reply in which the stand-in email is surely done, on a busy computer too
WRONG = {"error": {"code": "bad_request", "message": "That code did not work. Check it, or ask for a new one."}}


@pytest.fixture
def site(shared, built, supabase, resend, monkeypatch):
    """The hosted app with published data, and nobody signed in."""
    from chess_coach import openings, server

    openings.openings_dir().mkdir()
    for part in openings.PARTS:
        (openings.openings_dir() / f"{part}.tsv").write_text("eco\tname\tpgn\nC25\tVienna Game\t1. e4 e5 2. Nc3\n")
    openings.import_book()
    published.publish()
    for name, value in {
        "CHESS_COACH_HOSTED": "1", "ALLOWED_EMAIL": f" {OWNER.title()} ", "SUPABASE_DB_HOST": "db",
        "SUPABASE_DB_PASSWORD": "test", "CHESS_COACH_PROVIDER": "openrouter", "OPENROUTER_API_KEY": "test",
    }.items():  # fmt: skip
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(signin, "CODE_REPLY_SECONDS", 0.3)
    monkeypatch.setattr(signin, "WRONG_REPLY_SECONDS", 0.3)
    with TestClient(server.create_app(probe=False), base_url=SITE, follow_redirects=False) as client:
        yield client


def enter(site, email: str = OWNER, code: str = CODE):
    return site.post("/api/sign-in", json={"email": email, "code": code})


def test_every_route_is_closed_except_sign_in_and_health(site):
    """Walks the app's own routes, so one added later is checked too."""
    checked, open_ = [], []
    for path, methods in _routes(site.app.router):
        if not path.startswith("/api"):
            continue
        for method in methods - {"HEAD", "OPTIONS"}:
            for where in (path.replace("{", "").replace("}", ""), path):
                reply = site.request(method, where, json={})
                checked.append((method, path))
                if (method, path) in signin.OPEN:
                    open_.append((method, path))
                    assert reply.status_code != 401, path
                else:
                    assert reply.status_code == 401, (method, path)
                    assert reply.json()["error"]["code"] == "unauthorized"
    assert set(open_) == signin.OPEN
    assert {("POST", "/api/chat"), ("GET", "/api/games/{game_id}"), ("POST", "/api/sign-out")} < set(checked)
    contract = (config.ENGINE_ROOT.parent / "docs" / "api.md").read_text(encoding="utf-8")
    written = set(re.findall(r"^### (GET|POST|PATCH|PUT|DELETE) (/api\S*)$", contract, re.M))
    plain = {(method, re.sub(r"\{\w+\}", "{}", path)) for method, path in checked}
    assert plain == {(method, re.sub(r"\{\w+\}", "{}", path)) for method, path in written}


def _routes(router):
    for route in router.routes:
        inner = getattr(route, "original_router", None)  # FastAPI keeps an included router whole
        if inner is not None:
            prefix = route.include_context.prefix
            yield from ((prefix + path, methods) for path, methods in _routes(inner))
        else:
            yield route.path, set(route.methods or ())


@pytest.mark.parametrize("path", ["/api", "/api/", "/api/nothing", "/api/games/", "/api/health/", "/api//games"])
def test_addresses_that_are_no_route_are_closed_too(site, path):
    assert site.get(path).status_code == 401


def test_other_methods_on_an_open_route_are_closed(site):
    assert site.post("/api/health").status_code == 401 and site.get("/api/sign-in").status_code == 401
    assert "AFFERO" in site.get("/notices.txt").text  # the licences are for everyone


def test_health_says_little_to_a_stranger(site, supabase):
    supabase.away = True  # and it does not fetch the player's data for one
    said = site.get("/api/health").json()
    assert re.fullmatch(r"[0-9a-f]{12}", said.pop("build"))  # which page this server goes with
    assert said == {
        "ok": True, "version": "0.1.0", "claude": "unknown", "hosted": True, "signed_in": False, "players": [],
        "counts": None,
    }  # fmt: skip


def test_a_code_signs_in_and_signing_out_ends_it(site, supabase, resend):
    assert site.post("/api/sign-in/code", json={"email": OWNER}).json() == {"ok": True}
    assert len(resend.sent) == 1
    reply = enter(site, OWNER.upper(), f" {CODE} ")
    assert reply.status_code == 200 and reply.json() == {"ok": True} and supabase.ended == 1
    cookie = next(c for c in reply.headers.get_list("set-cookie") if c.startswith(f"{signin.COOKIE}="))
    for part in ("HttpOnly", "Secure", "SameSite=strict", "Path=/"):
        assert part in cookie
    assert "Domain" not in cookie and "theirs" not in str(reply.headers) + reply.text
    assert site.get("/api/games").json()["games"] and site.get("/api/health").json()["counts"]["library_puzzles"] == 3
    token = site.cookies[signin.COOKIE]
    with state.common() as con:
        assert token not in str(con.execute("SELECT * FROM sign_ins").fetchall())
    assert site.post("/api/sign-out").status_code == 200
    assert site.get("/api/games").status_code == 401
    assert site.get("/api/games", headers={"cookie": f"{signin.COOKIE}={token}"}).status_code == 401  # nor a kept copy


def test_another_address_gets_the_same_reply_and_no_email(site, supabase, resend, monkeypatch):
    monkeypatch.setattr(signin, "CODE_REPLY_SECONDS", ENOUGH)
    replies, took = [], []
    for email in (OWNER, "someone@example.com"):
        started = time.monotonic()
        replies.append(site.post("/api/sign-in/code", json={"email": email}))
        took.append(time.monotonic() - started)
        site.cookies.clear()
    assert replies[0].json() == replies[1].json() and replies[0].status_code == replies[1].status_code
    assert sorted(replies[0].headers) == sorted(replies[1].headers) and abs(took[0] - took[1]) < ENOUGH / 3
    assert len(supabase.made) == len(resend.sent) == 1
    assert enter(site, "someone@example.com").json() == enter(site, OWNER, "000000").json() == WRONG


FAILED = {
    "error": {
        "code": "unavailable",
        "message": "The email with the code could not be sent. Try again in a few minutes.",
    }
}


def test_the_email_holds_the_code_and_no_link(site, supabase, resend):
    site.post("/api/sign-in/code", json={"email": OWNER})
    assert supabase.made == [{"type": "magiclink", "email": OWNER}]
    (email,) = resend.sent
    assert (email["from"], email["to"]) == ("ChessBrain <onboarding@resend.dev>", [OWNER])
    assert email["subject"] == f"{CODE} is your ChessBrain code"
    for part in (email["text"], email["html"]):
        assert CODE in part and "one hour" in part and "If you did not ask for this, ignore it." in part
        assert not re.search(r"http|www|href|<img|link", part)


@pytest.mark.parametrize("answers", [[403], [500, 500], [None, None]])
def test_an_email_that_could_not_be_sent_is_told_to_everyone_alike(site, resend, answers, caplog, monkeypatch):
    monkeypatch.setattr(signin, "CODE_REPLY_SECONDS", ENOUGH)
    resend.answers = answers
    # The request whose own email fails is answered like any other, or its reply would point at the address.
    assert site.post("/api/sign-in/code", json={"email": OWNER}).status_code == 200
    stranger = site.post("/api/sign-in/code", json={"email": "someone@example.com"})
    owner = site.post("/api/sign-in/code", json={"email": OWNER})
    assert owner.status_code == stranger.status_code == 503 and owner.json() == stranger.json() == FAILED
    assert "did not take" in caplog.text or "could not be reached" in caplog.text
    assert CODE not in caplog.text and "re_test" not in caplog.text and OWNER not in caplog.text
    assert len(resend.sent) == 1  # there is no gap after a failure: the owner's second request sent one
    assert site.post("/api/sign-in/code", json={"email": "someone@example.com"}).status_code == 200


def test_a_failure_is_forgotten_after_an_hour(site, resend):
    resend.answers = [403]
    site.post("/api/sign-in/code", json={"email": OWNER})
    _age_tries(3700)
    assert site.post("/api/sign-in/code", json={"email": "someone@example.com"}).status_code == 200


def test_trying_again_after_no_answer_cannot_send_it_twice(site, resend):
    resend.answers = [None]
    assert site.post("/api/sign-in/code", json={"email": OWNER}).status_code == 200
    assert len(resend.sent) == 1 and len(resend.keys) == 2 and len(set(resend.keys)) == 1


def test_asking_again_within_a_minute_leaves_the_code_that_is_on_its_way(site, supabase, resend):
    for _ in range(2):
        assert site.post("/api/sign-in/code", json={"email": OWNER}).json() == {"ok": True}
    assert len(supabase.made) == len(resend.sent) == 1
    _age_tries(61)
    site.post("/api/sign-in/code", json={"email": OWNER})
    assert len(resend.sent) == 2
    enter(site)  # which uses the code up, so there is nothing to wait for
    site.post("/api/sign-in/code", json={"email": OWNER}, headers={"x-real-ip": "203.0.113.8"})
    assert len(resend.sent) == 3


def test_a_slow_email_does_not_hold_up_the_reply(site, resend, monkeypatch):
    """Seen from below the test client, which waits for the work after a reply."""
    replied = threading.Event()
    real = signin._email_a_code
    monkeypatch.setattr(signin, "_email_a_code", lambda: replied.wait(10) and real())

    async def receive():
        return {"type": "http.request", "body": json.dumps({"email": OWNER}).encode()}

    async def send(message):
        assert resend.sent == [] and message.get("status", 200) == 200
        if message["type"] == "http.response.body" and not message.get("more_body"):
            replied.set()

    scope = {
        "type": "http", "method": "POST", "path": "/api/sign-in/code", "raw_path": b"", "query_string": b"",
        "headers": [(b"host", b"chess.example"), (b"content-type", b"application/json")], "scheme": "https",
        "http_version": "1.1", "client": ("203.0.113.9", 1), "root_path": "",
    }  # fmt: skip
    asyncio.run(site.app(scope, receive, send))
    assert replied.is_set() and len(resend.sent) == 1


def test_when_supabase_is_away_no_code_is_made(site, supabase, monkeypatch):
    monkeypatch.setattr(signin, "CODE_REPLY_SECONDS", ENOUGH)
    supabase.away = True
    assert site.post("/api/sign-in/code", json={"email": OWNER}).json() == {"ok": True}
    assert site.post("/api/sign-in/code", json={"email": "someone@example.com"}).json() == FAILED
    assert enter(site).json() == WRONG


def test_tries_are_limited_for_each_network(site, supabase):
    for n in range(1, 6):
        reply = site.post("/api/sign-in/code", json={"email": "a@b.c"}, headers={"x-real-ip": "203.0.113.5"})
        assert reply.status_code == (200 if n <= 3 else 429)
    assert "15 minutes" in reply.json()["error"]["message"]
    for n in range(6):  # the same household, by IPv6
        reply = site.post(
            "/api/sign-in", json={"email": OWNER, "code": "000000"}, headers={"x-real-ip": f"2001:db8::{n + 1}"}
        )
    assert reply.status_code == 429
    assert enter(site).status_code == 200  # another network is not held up
    _age_tries(1000)
    for _ in range(3):
        reply = site.post("/api/sign-in/code", json={"email": "a@b.c"}, headers={"x-real-ip": "203.0.113.5"})
    assert reply.status_code == 429 and "tomorrow" in reply.json()["error"]["message"]


def _tries() -> int:
    with state.common() as con:
        return con.execute("SELECT count(*) FROM sign_in_tries").fetchone()[0]


def test_a_stranger_cannot_fill_the_table_of_tries(site, monkeypatch):
    """Every try was a row in the owner's database, a refused one too, and a new address each time was never refused."""
    for what, path, more in (("code", "/api/sign-in/code", {}), ("check", "/api/sign-in", {"code": "000000"})):
        monkeypatch.setitem(signin.NETWORK_LIMITS, what, ((4, 900),))
        before, replies = _tries(), []
        for n in range(8):
            there = {"x-real-ip": "203.0.113.5"}
            replies.append(site.post(path, json={"email": f"a{n}@b.c"} | more, headers=there).status_code)
        assert replies[4:] == [429] * 4 and 429 not in replies[:4]
        assert _tries() - before == 8  # of those four, one for the network and one for the address
    assert enter(site).status_code == 200  # another network is not held up


def test_the_owners_browsers_can_be_signed_out_from_the_command_line(site):
    """A phone that was lost stayed signed in for its 30 days."""
    enter(site)
    phone = site.cookies.get(signin.COOKIE)
    site.cookies.clear()
    enter(site)
    here = site.cookies.get(signin.COOKIE)
    assert signin.signed_in(phone) and signin.signed_in(here)
    [first, second] = signin.sessions()
    assert first.id != second.id and first.created_at <= second.created_at
    assert signin.end_sessions(first.id) == 1
    assert not signin.signed_in(phone) and signin.signed_in(here)
    assert signin.end_sessions("nope") == 0
    assert signin.end_sessions(None) == 1 and not signin.signed_in(here)


def _age_tries(seconds: int) -> None:
    with state.common() as con:
        con.execute("UPDATE sign_in_tries SET at = at - ?", (seconds,))


def test_a_day_of_guessing_reaches_supabase_twenty_times(site, supabase, monkeypatch):
    monkeypatch.setattr(signin, "WRONG_REPLY_SECONDS", 0)
    site.post("/api/sign-in/code", json={"email": OWNER})
    for hour in range(4):
        for n in range(10):
            reply = site.post(
                "/api/sign-in", json={"email": OWNER, "code": "000000"}, headers={"x-real-ip": f"203.0.{hour}.{n}"}
            )
            assert reply.json() == WRONG
        _age_tries(3700)
    assert supabase.checked == 20
    assert enter(site).json() == WRONG  # the right code, but the guesses are used up
    _age_tries(86400)
    assert enter(site).status_code == 200


def test_the_owner_gets_ten_emails_a_day_at_most(site, resend, monkeypatch):
    monkeypatch.setattr(signin, "EMAIL_GAP_SECONDS", 0)
    for hour in range(4):
        for n in range(5):
            site.post("/api/sign-in/code", json={"email": OWNER}, headers={"x-real-ip": f"203.0.{hour}.{n}"})
        assert len(resend.sent) == min(5 * (hour + 1), 10)
        _age_tries(3700)


def test_guesses_from_many_networks_are_limited_without_saying_so(site, monkeypatch):
    monkeypatch.setitem(signin.ADDRESS_LIMITS, "check", ((3, 3600),))
    for n in range(4):
        body = {"email": OWNER, "code": CODE if n == 3 else "000000"}
        reply = site.post("/api/sign-in", json=body, headers={"x-real-ip": f"203.0.113.{n}"})
        assert reply.json() == WRONG


def test_a_proof_for_someone_else_does_not_sign_in(site, supabase):
    site.post("/api/sign-in/code", json={"email": OWNER})
    supabase.user = "someone@example.com"
    assert enter(site).json() == WRONG
    assert site.get("/api/games").status_code == 401


@pytest.mark.parametrize("token", ["", "x", "theirs", "%27%20OR%201=1", "A" * 43, "A" * 5000])
def test_a_made_up_session_is_refused(site, token):
    enter(site)
    site.cookies.clear()
    assert site.get("/api/games", headers={"cookie": f"{signin.COOKIE}={token}"}).status_code == 401


def test_an_old_session_and_one_for_another_owner_are_over(site, monkeypatch):
    enter(site)
    monkeypatch.setenv("ALLOWED_EMAIL", "new@example.com")
    assert site.get("/api/games").status_code == 401
    monkeypatch.setenv("ALLOWED_EMAIL", OWNER)
    assert site.get("/api/games").status_code == 200
    with state.common() as con:
        con.execute("UPDATE sign_ins SET expires_at = ?", (time.time() - 1,))
    assert site.get("/api/games").status_code == 401


def test_without_a_setting_it_does_not_start(shared, data_dir, monkeypatch):
    from chess_coach import api

    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    monkeypatch.delenv("ALLOWED_EMAIL", raising=False)
    with pytest.raises(RuntimeError, match="ALLOWED_EMAIL"):
        api.create_app()
    for name in signin.NEEDED:
        monkeypatch.setenv(name, "test")
    monkeypatch.setenv("CHESS_COACH_STATE", "sqlite")
    with pytest.raises(RuntimeError, match="CHESS_COACH_STATE=postgres"):
        api.create_app()


def join(site, secret: str, email: str = "Sam@example.com", network: str = "203.0.113.20"):
    return site.post("/api/join", json={"secret": secret, "email": email}, headers={"x-real-ip": network})


def refused(verdict: str) -> dict:
    return {"error": {"code": "bad_request", "message": signin.REFUSED[verdict]}}


NOW = 1_800_000_000.0


@pytest.mark.parametrize(("changed", "email", "verdict"), [
    ({}, "sam@example.com", "open"),
    ({"used_by": "sam@example.com"}, "sam@example.com", "open"),  # again, in a new browser
    ({"used_by": "sam@example.com"}, " Sam@Example.com ", "open"),
    ({"used_by": "sam@example.com"}, "pat@example.com", "used"),
    ({"used_by": "sam@example.com"}, None, "open"),  # what the list says of it
    ({"expires_at": NOW}, "sam@example.com", "expired"),
    ({"expires_at": NOW + 1}, "sam@example.com", "open"),
    ({"revoked_at": NOW - 1}, "sam@example.com", "revoked"),
    ({"revoked_at": NOW - 1, "expires_at": NOW - 2, "used_by": "pat@example.com"}, "sam@example.com", "revoked"),
    ({"expires_at": NOW - 2, "used_by": "pat@example.com"}, "sam@example.com", "expired"),
])  # fmt: skip
def test_what_a_link_is_worth(changed, email, verdict):
    fresh = signin.Invite("invite_1", NOW - 5, NOW + 5, None, None)
    assert signin.decide(replace(fresh, **changed), email, NOW) == verdict


def test_a_secret_nobody_was_given_is_worth_nothing():
    assert signin.decide(None, "sam@example.com", NOW) == "unknown"


def test_an_invite_lets_a_guest_in_and_ending_it_puts_them_out(site, resend, supabase):
    enter(site)
    owner = site.cookies[signin.COOKIE]
    site.cookies.clear()
    invite_id, secret = signin.invite()
    other_id, other = signin.invite()
    guests = []
    for given in (secret, secret, other):
        reply = join(site, given, network=f"203.0.113.{len(guests)}")
        assert reply.status_code == 200 and reply.json() == {"ok": True}
        assert "Max-Age=2592000" in reply.headers["set-cookie"] and "HttpOnly" in reply.headers["set-cookie"]
        guests.append(site.cookies[signin.COOKIE])
        assert site.get("/api/games").json()["games"] and site.get("/api/health").json()["signed_in"]
        site.cookies.clear()
    assert resend.sent == [] and len(supabase.made) == 0  # and no email is sent to the address they gave
    with state.common() as con:
        kept = str([con.execute(f"SELECT * FROM {t}").fetchall() for t in ("invites", "guest_sign_ins")])
    assert not [s for s in (secret, other, *guests) if s in kept]
    listed = [(one.id, one.used_by, verdict, browsers) for one, verdict, browsers in signin.invites()]
    assert listed == [(invite_id, "sam@example.com", "open", 2), (other_id, "sam@example.com", "open", 1)]

    assert signin.end_invite(invite_id) == 2 and signin.end_invite(invite_id) == 0
    assert signin.end_invite("invite_0") is None
    inside = [
        site.get("/api/games", headers={"cookie": f"{signin.COOKIE}={token}"}).status_code for token in (*guests, owner)
    ]
    assert inside == [401, 401, 200, 200]
    assert join(site, secret).json() == refused("revoked")
    assert [verdict for _, verdict, _ in signin.invites()] == ["revoked", "open"]


def test_a_link_belongs_to_who_opened_it_first(site):
    _, secret = signin.invite()
    assert join(site, secret).status_code == 200
    site.cookies.clear()
    assert join(site, secret, "pat@example.com").json() == refused("used") and not site.cookies
    assert join(site, secret, " sam@EXAMPLE.com").status_code == 200


def test_of_two_who_open_a_new_link_at_once_one_is_first(site):
    for _ in range(5):
        _, secret = signin.invite()
        with ThreadPoolExecutor(6) as pool:
            got = list(pool.map(signin._join, [secret] * 6, [f"guest{n % 3}@example.com" for n in range(6)]))
        first = signin.invites()[-1][0].used_by
        assert [token is not None for _, token in got] == [f"guest{n % 3}@example.com" == first for n in range(6)]


def test_ending_a_link_while_it_is_opened_leaves_nobody_in(site):
    for _ in range(5):
        invite_id, secret = signin.invite()
        with ThreadPoolExecutor(5) as pool:
            tokens = [pool.submit(signin._join, secret, "sam@example.com") for _ in range(4)]
            pool.submit(signin.end_invite, invite_id).result()
        assert not [t for t in tokens if signin.signed_in(t.result()[1])]


def test_a_guest_who_asks_for_codes_uses_up_none_of_the_owners(site, resend):
    """They may be in one house, and the sign-in page is easily taken for the invite's."""
    for _ in range(5):
        guest = site.post("/api/sign-in/code", json={"email": "sam@example.com"})
        enter(site, "sam@example.com", "000000")
    assert guest.status_code == 429 and enter(site, "sam@example.com").status_code == 429 and resend.sent == []
    assert site.post("/api/sign-in/code", json={"email": OWNER}).status_code == 200 and len(resend.sent) == 1
    assert enter(site).status_code == 200


def test_the_counts_of_codes_are_kept_for_each_address(site, resend, monkeypatch):
    monkeypatch.setattr(signin, "EMAIL_GAP_SECONDS", 0)
    monkeypatch.setitem(signin.LIMITS, "code", ((100, 900),))
    for _ in range(6):
        site.post("/api/sign-in/code", json={"email": OWNER})
    assert len(resend.sent) == 5 and signin._last_email()[0] == "sent"
    monkeypatch.setenv("ALLOWED_EMAIL", "pat@example.com")
    assert signin._last_email()[1] == float("inf")
    site.post("/api/sign-in/code", json={"email": "pat@example.com"})
    assert len(resend.sent) == 6


def test_a_guest_can_sign_out(site):
    _, secret = signin.invite()
    join(site, secret)
    token = site.cookies[signin.COOKIE]
    assert site.post("/api/sign-out").status_code == 200
    assert site.get("/api/games", headers={"cookie": f"{signin.COOKIE}={token}"}).status_code == 401


def test_a_link_and_a_guests_session_are_over_after_their_days(site):
    _, secret = signin.invite()
    join(site, secret)
    with state.common() as con:
        con.execute("UPDATE invites SET expires_at = ?", (time.time() - 1,))
    assert join(site, secret).json() == refused("expired")
    assert site.get("/api/games").status_code == 200
    with state.common() as con:
        con.execute("UPDATE guest_sign_ins SET expires_at = ?", (time.time() - 1,))
    assert site.get("/api/games").status_code == 401


@pytest.mark.parametrize("secret", ["wrong", " ", "' OR 1=1 --", "A" * 43])
def test_a_wrong_link_lets_nobody_in(site, secret):
    signin.invite()
    started = time.monotonic()
    assert join(site, secret).json() == refused("unknown")
    assert time.monotonic() - started >= signin.WRONG_REPLY_SECONDS and signin.COOKIE not in site.cookies
    assert site.get("/api/games").status_code == 401


def test_the_stored_hash_is_no_key(site):
    signin.invite()
    with state.common() as con:
        stored = con.execute("SELECT secret_hash FROM invites").fetchone()[0]
    assert join(site, stored).json() == refused("unknown")


def test_tries_at_a_link_are_limited(site, monkeypatch):
    monkeypatch.setattr(signin, "WRONG_REPLY_SECONDS", 0)
    _, secret = signin.invite()
    assert [join(site, "wrong").status_code for _ in range(5)] == [400] * 5
    assert join(site, secret).status_code == 429  # even the right one, from there
    assert join(site, secret, network="203.0.113.21").status_code == 200
    assert enter(site).status_code == 200  # codes are counted apart


@pytest.mark.parametrize("email", ["", "sam", "a b@c", "@", "a@" + "b" * 300])
def test_a_guest_gives_something_like_an_address(site, email):
    _, secret = signin.invite()
    assert join(site, secret, email).status_code == 400 and signin.COOKIE not in site.cookies


def test_a_guest_can_change_player_and_a_stranger_cannot_ask_who_there_is(site, friend, supabase, monkeypatch):
    from chess_coach import players

    monkeypatch.delenv("CHESS_COACH_HOSTED")
    published.publish()
    published.forget()
    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    for named in ("friend", "nobody"):
        assert site.get("/api/games", headers={players.HEADER: named}).status_code == 401
    _, secret = signin.invite()
    join(site, secret)
    assert [p["id"] for p in site.get("/api/health").json()["players"]] == ["main", "friend"]
    seen = [site.get("/api/games", headers={players.HEADER: who}).json()["games"][0]["opponent"] for who in
            ("main", "friend", "main")]  # fmt: skip
    assert [name[:3] for name in seen] == ["opp", "pal", "opp"]


def test_the_command_prints_a_link_once(shared, monkeypatch, capsys):
    from chess_coach import cli

    def run(*args: str) -> str:
        monkeypatch.setattr("sys.argv", ["chess-coach", "invite", *args])
        cli.main()
        return capsys.readouterr().out

    made = run("make", SITE + "/")
    link, note = made.splitlines()[0], made.splitlines()[-1]
    secret, invite_id = link.removeprefix(f"{SITE}/join#"), note.split()[-1]
    assert len(secret) == 43 and "not opened yet" in run("list") and signin._join(secret, "sam@example.com")[1]
    listed = run("list")
    assert invite_id in listed and "opened by sam@example.com, 1 browser signed in" in listed and secret not in listed
    assert "1 browser signed out" in run("end", invite_id) and "ended 2" in run("list")
    for wrong in (("make",), ("make", "chess.example"), ("end", "invite_1")):
        with pytest.raises(SystemExit):
            run(*wrong)
    monkeypatch.setenv("CHESS_COACH_STATE", "sqlite")
    with pytest.raises(SystemExit, match="hosted"):
        run("list")


def test_jobs_say_where_games_are_fetched(site):
    enter(site)
    reply = site.post("/api/jobs", json={"kind": "refresh"})
    assert reply.status_code == 503 and "your own computer" in reply.json()["error"]["message"]
    with pytest.raises(jobs.NoJobsHereError):
        jobs.start("game", {"game_id": "1"})
    from chess_coach.coach import prompts

    with config.playing_as(None):
        assert "on the internet" in prompts.app_prompt()


def test_this_computer_needs_no_sign_in(chat_client):
    found = chat_client.get("/api/health").json()
    assert (found["hosted"], found["signed_in"]) == (False, True)
    assert chat_client.get("/api/games").status_code == 200
    assert chat_client.post("/api/sign-out").status_code in (404, 405)


# ---------- the routes alone, with the state in SQLite, so that these run where there is no Postgres ----------


@pytest.fixture
def routes(data_dir, supabase, resend, monkeypatch):
    from fastapi import FastAPI
    from fastapi.responses import JSONResponse

    from chess_coach import api

    monkeypatch.setenv("ALLOWED_EMAIL", OWNER)
    monkeypatch.setattr(signin, "CODE_REPLY_SECONDS", ENOUGH)
    with state.common() as con:  # the tables that only the hosted copy has, from the same steps
        for step in migrations.MIGRATIONS:
            for sql in migrations.statements(step.hosted_once):
                con.execute(sql)
    app = FastAPI()
    app.include_router(signin.router(), prefix="/api")
    app.add_exception_handler(
        api.ApiError, lambda _, err: JSONResponse(api.error_body(err.code, err.message), err.status)
    )
    with TestClient(app, base_url=SITE) as client:
        yield client


def test_the_first_reply_while_no_email_can_be_sent_does_not_point_at_the_address(routes, resend):
    """It said that the email could not be sent, which only the allowed address could be told first."""
    resend.answers = [403]
    assert routes.post("/api/sign-in/code", json={"email": OWNER}).json() == {"ok": True}
    stranger = routes.post("/api/sign-in/code", json={"email": "someone@example.com"})
    owner = routes.post("/api/sign-in/code", json={"email": OWNER})
    assert owner.status_code == stranger.status_code == 503 and owner.json() == stranger.json() == FAILED
    assert len(resend.sent) == 1  # there is no gap after a failure: the owner's second request sent one
    assert routes.post("/api/sign-in/code", json={"email": "someone@example.com"}).json() == {"ok": True}


def test_a_try_that_is_refused_for_its_address_leaves_no_row_for_its_network(routes, monkeypatch):
    monkeypatch.setattr(signin, "CODE_REPLY_SECONDS", 0.0)
    replies = [routes.post("/api/sign-in/code", json={"email": "a@b.c"}).status_code for _ in range(6)]
    assert replies == [200] * 3 + [429] * 3
    assert _tries() == 6  # of the three that were let through, one for the network and one for the address
