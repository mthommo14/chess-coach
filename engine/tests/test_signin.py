"""Signing in to the hosted copy, and that nothing is answered without it."""

import re
import time

import pytest
from fastapi.testclient import TestClient

from chess_coach import config, jobs, published, signin, state
from tests.supabase_fake import CODE, OWNER

SITE = "https://chess.example"
WRONG = {"error": {"code": "bad_request", "message": "That code did not work. Check it, or ask for a new one."}}


@pytest.fixture
def site(shared, built, supabase, monkeypatch):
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
        "CHESS_COACH_SITE": "", "VERCEL_PROJECT_PRODUCTION_URL": "chess.example", "VERCEL_URL": "chess-1.example",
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
    written = set(re.findall(r"^### (GET|POST) (/api\S*)$", contract, re.M))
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


def test_health_says_little_to_a_stranger(site, supabase):
    supabase.away = True  # and it does not fetch the player's data for one
    assert site.get("/api/health").json() == {
        "ok": True, "version": "0.1.0", "claude": "unavailable", "hosted": True, "signed_in": False, "counts": None,
    }  # fmt: skip


def test_a_code_signs_in_and_signing_out_ends_it(site, supabase):
    assert site.post("/api/sign-in/code", json={"email": OWNER}).json() == {"ok": True}
    assert [m["email"] for m in supabase.sent] == [OWNER]
    reply = enter(site, OWNER.upper(), f" {CODE} ")
    assert reply.status_code == 200 and reply.json() == {"ok": True} and supabase.ended == 1
    cookie = next(c for c in reply.headers.get_list("set-cookie") if c.startswith(f"{signin.COOKIE}="))
    for part in ("HttpOnly", "Secure", "SameSite=strict", "Path=/"):
        assert part in cookie
    assert "Domain" not in cookie and "theirs" not in str(reply.headers) + reply.text
    assert site.get("/api/games").json()["games"] and site.get("/api/health").json()["counts"]["library_puzzles"] == 3
    token = site.cookies[signin.COOKIE]
    with state.connect() as con:
        assert token not in str(con.execute("SELECT * FROM sign_ins").fetchall())
    assert site.post("/api/sign-out").status_code == 200
    assert site.get("/api/games").status_code == 401
    assert site.get("/api/games", headers={"cookie": f"{signin.COOKIE}={token}"}).status_code == 401  # nor a kept copy


def test_the_link_in_the_email_works_in_the_same_browser(site, supabase):
    site.post("/api/sign-in/code", json={"email": OWNER})
    assert supabase.sent[0]["back_to"] == f"{SITE}/api/sign-in/link" and supabase.sent[0]["code_challenge"]
    kept = dict(site.cookies)
    site.cookies.clear()
    assert site.get("/api/sign-in/link?code=from-the-link").headers["location"] == "/?sign_in=browser"
    site.cookies.update(kept)
    assert site.get("/api/sign-in/link?code=wrong").headers["location"] == "/?sign_in=link"
    assert site.get("/api/sign-in/link").headers["location"] == "/?sign_in=link"
    assert site.get("/api/games").status_code == 401
    reply = site.get("/api/sign-in/link?code=from-the-link")
    assert (reply.status_code, reply.headers["location"]) == (303, "/")
    assert site.get("/api/games").status_code == 200


def test_another_address_gets_the_same_reply_and_no_email(site, supabase):
    replies, took = [], []
    for email in (OWNER, "someone@example.com"):
        started = time.monotonic()
        replies.append(site.post("/api/sign-in/code", json={"email": email}))
        took.append(time.monotonic() - started)
        site.cookies.clear()
    assert replies[0].json() == replies[1].json() and replies[0].status_code == replies[1].status_code
    assert sorted(replies[0].headers) == sorted(replies[1].headers) and abs(took[0] - took[1]) < 0.15
    assert len(supabase.sent) == 1
    assert enter(site, "someone@example.com").json() == enter(site, OWNER, "000000").json() == WRONG


def test_a_failed_email_is_not_shown(site, supabase):
    supabase.away = True
    assert site.post("/api/sign-in/code", json={"email": OWNER}).json() == {"ok": True}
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


def _age_tries(seconds: int) -> None:
    with state.connect() as con:
        con.execute("UPDATE sign_in_tries SET at = at - ?", (seconds,))


def test_a_day_of_guessing_reaches_supabase_twenty_times_and_the_link_still_works(site, supabase, monkeypatch):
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
    assert site.get("/api/sign-in/link?code=from-the-link").headers["location"] == "/"
    assert site.get("/api/games").status_code == 200


def test_the_owner_gets_ten_emails_a_day_at_most(site, supabase):
    for hour in range(4):
        for n in range(5):
            site.post("/api/sign-in/code", json={"email": OWNER}, headers={"x-real-ip": f"203.0.{hour}.{n}"})
        assert len(supabase.sent) == min(5 * (hour + 1), 10)
        _age_tries(3700)


@pytest.mark.parametrize(
    "host", ["evil.example", "chess.example.evil.example", "chess.example:444", "chess.example@evil.example"]
)
def test_the_link_never_leads_to_an_address_that_is_not_ours(site, supabase, host):
    site.post("/api/sign-in/code", json={"email": OWNER}, headers={"host": host, "x-forwarded-host": host})
    assert supabase.sent[0]["back_to"] == f"{SITE}/api/sign-in/link"


def test_the_link_leads_back_to_the_deployment_that_was_asked(site, supabase):
    site.post("/api/sign-in/code", json={"email": OWNER}, headers={"host": "chess-1.example"})
    assert supabase.sent[0]["back_to"] == "https://chess-1.example/api/sign-in/link"


def test_guesses_from_many_networks_are_limited_without_saying_so(site, monkeypatch):
    monkeypatch.setitem(signin.OWNER_LIMITS, "check", ((3, 3600),))
    for n in range(4):
        body = {"email": OWNER, "code": CODE if n == 3 else "000000"}
        reply = site.post("/api/sign-in", json=body, headers={"x-real-ip": f"203.0.113.{n}"})
        assert reply.json() == WRONG


def test_a_proof_for_someone_else_does_not_sign_in(site, supabase):
    site.post("/api/sign-in/code", json={"email": OWNER})
    supabase.user = "someone@example.com"
    assert enter(site).json() == WRONG
    assert site.get("/api/sign-in/link?code=from-the-link").headers["location"] == "/?sign_in=link"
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
    with state.connect() as con:
        con.execute("UPDATE sign_ins SET expires_at = ?", (time.time() - 1,))
    assert site.get("/api/games").status_code == 401


def test_without_a_setting_it_does_not_start(shared, data_dir, monkeypatch):
    from chess_coach import api

    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    monkeypatch.delenv("ALLOWED_EMAIL", raising=False)
    with pytest.raises(RuntimeError, match="ALLOWED_EMAIL"):
        api.create_app()


def test_jobs_say_where_games_are_fetched(site):
    enter(site)
    reply = site.post("/api/jobs", json={"kind": "refresh"})
    assert reply.status_code == 503 and "your own computer" in reply.json()["error"]["message"]
    with pytest.raises(jobs.NoJobsHereError):
        jobs.start("game", {"game_id": "1"})
    from chess_coach.coach import prompts

    assert "on the internet" in prompts.app_prompt()


def test_this_computer_needs_no_sign_in(chat_client):
    found = chat_client.get("/api/health").json()
    assert (found["hosted"], found["signed_in"]) == (False, True)
    assert chat_client.get("/api/games").status_code == 200
    assert chat_client.post("/api/sign-out").status_code in (404, 405)
