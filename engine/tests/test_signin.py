"""Signing in to the hosted copy, and that nothing is answered without it. What a code is worth is in test_codes.py."""

import contextlib
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest

from chess_coach import accounts_store, config, players, published, signin, state
from tests.hosted import OWNER, Browser, code_in, later

ALEX = "alex@example.com"


def test_every_route_is_closed_except_sign_in_and_health(site):
    """Walks the app's own routes, so one added later is checked too."""
    checked, open_ = [], []
    for path, methods in routes(site.app.router):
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


def routes(router):
    for route in router.routes:
        inner = getattr(route, "original_router", None)  # FastAPI keeps an included router whole
        if inner is not None:
            prefix = route.include_context.prefix
            yield from ((prefix + path, methods) for path, methods in routes(inner))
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
    said = site.get("/api/health?counts=true").json()
    assert re.fullmatch(r"[0-9a-f]{12}", said.pop("build"))  # which page this server goes with
    assert said == {
        "ok": True, "version": "0.1.0", "claude": "unknown", "hosted": True, "signed_in": False, "players": [],
        "session_ends": None, "account": None, "counts": None,
    }  # fmt: skip


# ---------- coming in ----------


def test_a_code_makes_an_account_and_signing_out_ends_it(site, resend):
    began = datetime.now(UTC)
    reply = site.wants_code(ALEX.title())
    assert reply.status_code == 200 and set(reply.json()) == {"ask", "sent", "again_at", "expires_at"}
    assert reply.json()["sent"] is True and resend.sent[0]["to"] == [ALEX]
    again = datetime.fromisoformat(reply.json()["again_at"])
    assert again - began >= timedelta(seconds=59) and again - datetime.now(UTC) <= timedelta(seconds=61)
    assert accounts_store.everybody() == [], "asking makes no account"
    reply = site.enters(code_in(resend.sent[0]))
    assert reply.status_code == 200 and reply.json() == {"ok": True}
    [cookie] = reply.headers.get_list("set-cookie")
    assert cookie.startswith(f"{signin.COOKIE}=")
    for part in ("HttpOnly", "Secure", "SameSite=strict", "Path=/", "Max-Age=2592000"):
        assert part in cookie
    assert "Domain" not in cookie
    said = site.get("/api/health").json()
    assert said["signed_in"] and said["account"] == {"email": ALEX, "owner": False, "link_asked": False}
    left = datetime.fromisoformat(said["session_ends"]) - datetime.now(UTC)
    assert timedelta(days=29, hours=23) < left <= timedelta(days=30)
    token = site.token
    with state.common() as con:
        assert token not in str([tuple(r) for r in con.execute("SELECT * FROM account_sessions").fetchall()])
    assert site.post("/api/sign-out").json() == {"ok": True}
    assert site.get("/api/account").status_code == 401
    kept_copy = site.get("/api/account", headers={"cookie": f"{signin.COOKIE}={token}"})
    assert kept_copy.status_code == 401
    assert Browser(site.app).comes_in(resend, ALEX).account().email == ALEX
    assert len(accounts_store.everybody()) == 1, "the second time it is the same account"


def test_the_owner_has_the_players_from_the_settings_and_nobody_else_has(friend, site, resend):
    published.forget()
    site.comes_in(resend, OWNER)
    said = site.get("/api/health").json()
    assert said["account"] == {"email": OWNER, "owner": True, "link_asked": True}
    assert [one["id"] for one in said["players"]] == ["main", "friend"] and said["counts"] is None
    assert published._shelf("main").manifest is None  # nobody has to wait for the games to hear who is here
    seen = [site.get("/api/games", headers={players.HEADER: who}).json()["games"][0]["opponent"] for who in
            ("main", "friend", "main")]  # fmt: skip
    assert [name[:3] for name in seen] == ["opp", "pal", "opp"]
    assert site.get("/api/health?counts=true").json()["counts"]["library_puzzles"] == 3

    alex = Browser(site.app).comes_in(resend, ALEX)
    said = alex.get("/api/health?counts=true").json()
    assert (said["players"], said["counts"]) == ([], None)
    for named in (None, "main", "friend", "nobody"):
        reply = alex.get("/api/games", headers={players.HEADER: named} if named else {})
        assert reply.status_code == 404 and reply.json()["error"]["message"] == players.NOT_YOURS


def test_what_goes_wrong_is_told_as_the_contract_says(site, resend, monkeypatch):
    def told(reply, status: int, code: str, later_on: bool = False) -> None:
        error = reply.json()["error"]
        assert (reply.status_code, error["code"]) == (status, code), error
        assert ("retry_at" in error) is later_on
        assert not later_on or datetime.fromisoformat(error["retry_at"]) > datetime.now(UTC) - timedelta(seconds=2)

    told(site.wants_code("alex"), 400, "bad_request")
    told(site.enters("12345678", "made up"), 400, "expired")
    resend.answers = [403]
    told(site.wants_code(ALEX), 503, "unavailable")
    assert site.wants_code(ALEX).status_code == 200
    told(Browser(site.app).wants_code(ALEX), 429, "too_many", later_on=True)
    assert site.wants_code(ALEX, site.ask).json()["sent"] is False
    right = code_in(resend.sent[0])
    wrong = ("1" if right[0] == "0" else "0") + right[1:]
    for _ in range(4):
        told(site.enters(wrong), 400, "bad_request")
    told(site.enters(wrong), 429, "too_many", later_on=True)
    told(site.enters(right), 429, "too_many", later_on=True)
    monkeypatch.setenv("CHESS_COACH_SIGN_UP", "owner")
    told(site.wants_code("sam@example.com"), 403, "closed")
    for body in ({}, {"email": 7}, {"email": "a" * 400}, {"email": ALEX, "ask": "a" * 200}):
        told(site.post("/api/sign-in/code", json=body), 400, "bad_request")


def test_one_household_is_one_network_by_ipv6(site, monkeypatch):
    monkeypatch.setattr("chess_coach.codes.NETWORK", ((2, 900),))
    replies = [
        Browser(site.app, network).wants_code(f"p{n}@example.com").status_code
        for n, network in enumerate(("2001:db8:0:1::1", "2001:db8:0:1::2", "2001:db8:0:1:9::", "2001:db8:0:2::1"))
    ]
    assert replies == [200, 200, 429, 200]


def test_signing_in_again_ends_the_session_this_browser_had(site, resend):
    site.comes_in(resend, ALEX)
    before = site.token
    site.comes_in(resend, "sam@example.com")
    assert accounts_store.session(before) is None and site.account().email == "sam@example.com"


# ---------- many at once ----------


def test_of_codes_asked_for_at_once_one_is_sent(site, resend):
    browsers = [Browser(site.app, f"203.0.113.{n}") for n in range(8)]
    with ThreadPoolExecutor(8) as pool:
        got = [r.status_code for r in pool.map(lambda b: b.wants_code(ALEX), browsers)]
    assert sorted(got) == [200] + [429] * 7 and len(resend.sent) == 1


def test_the_same_right_code_entered_at_once_lets_one_in(site, resend):
    site.wants_code(ALEX)
    code = code_in(resend.sent[0])
    browsers = [Browser(site.app, f"203.0.113.{n}") for n in range(8)]
    with ThreadPoolExecutor(8) as pool:
        got = [r.status_code for r in pool.map(lambda b: b.enters(code, site.ask), browsers)]
    assert sorted(got) == [200] + [400] * 7
    assert len(accounts_store.browsers(accounts_store.named(ALEX).id)) == 1


def test_guesses_sent_together_do_not_share_a_try(site, resend):
    site.wants_code(ALEX)
    right = code_in(resend.sent[0])
    guesses = [f"{n:08d}" for n in range(12) if f"{n:08d}" != right]
    browsers = [Browser(site.app, f"203.0.113.{n}") for n in range(len(guesses))]
    with ThreadPoolExecutor(12) as pool:
        got = [r.status_code for r in pool.map(lambda b, g: b.enters(g, site.ask), browsers, guesses)]
    assert got.count(400) == 4 and set(got) == {400, 429}
    assert site.enters(right).status_code == 429


def test_two_first_codes_of_one_address_entered_at_once_make_one_account(site, resend):
    first, second = Browser(site.app, "203.0.113.1"), Browser(site.app, "203.0.113.2")
    first.wants_code(ALEX)
    later(61)
    second.wants_code(ALEX)
    codes = [code_in(email) for email in resend.sent]
    with ThreadPoolExecutor(2) as pool:
        got = [r.status_code for r in pool.map(lambda b, c: b.enters(c), (first, second), codes)]
    assert got == [200, 200] and len(accounts_store.everybody()) == 1
    assert first.account().id == second.account().id


# ---------- the gate ----------


@pytest.mark.parametrize("token", ["", "x", "%27%20OR%201=1", "A" * 43, "A" * 5000])
def test_a_made_up_session_is_refused(site, resend, token):
    site.comes_in(resend, ALEX)
    reply = Browser(site.app).get("/api/account", headers={"cookie": f"{signin.COOKIE}={token}"})
    assert reply.status_code == 401


def test_the_hash_in_the_table_is_no_cookie(site, resend):
    site.comes_in(resend, ALEX)
    with state.common() as con:
        [(stored,)] = con.execute("SELECT token_hash FROM account_sessions").fetchall()
    reply = Browser(site.app).get("/api/account", headers={"cookie": f"{signin.COOKIE}={stored}"})
    assert reply.status_code == 401


def test_a_session_that_ran_out_or_whose_account_is_stopped_or_deleted_is_over(site, resend):
    for end in ("ran out", "stopped", "deleted"):
        email = f"{end.replace(' ', '')}@example.com"
        browser = Browser(site.app).comes_in(resend, email)
        assert browser.get("/api/account").status_code == 200
        its_id = browser.account().id
        with state.common() as con:
            if end == "ran out":
                con.execute("UPDATE account_sessions SET expires_at = 1 WHERE account_id = ?", (its_id,))
            else:  # the row alone, as if its sessions had not been ended with it
                con.execute(f"UPDATE accounts SET {end}_at = 1 WHERE id = ?", (its_id,))
        for reply in (browser.get("/api/account"), browser.get("/api/games")):
            assert reply.status_code == 401 and reply.json()["error"]["code"] == "unauthorized"
        assert browser.get("/api/health").json()["signed_in"] is False


def test_the_owner_is_whoever_the_setting_names_now(site, resend, monkeypatch):
    site.comes_in(resend, OWNER)
    monkeypatch.setenv("ALLOWED_EMAIL", "new@example.com")
    assert site.get("/api/account").json()["owner"] is False
    assert site.get("/api/games").status_code == 404
    new = Browser(site.app).comes_in(resend, "new@example.com")
    assert new.get("/api/account").json()["owner"] is True and new.get("/api/games").json()["games"]


def test_signing_out_everywhere_ends_every_session_of_this_account_alone(site, resend):
    phone, laptop = Browser(site.app).comes_in(resend, ALEX), Browser(site.app).comes_in(resend, ALEX)
    sam = Browser(site.app).comes_in(resend, "sam@example.com")
    assert laptop.get("/api/account").json()["sessions"] == 2
    assert laptop.post("/api/sign-out", json={"everywhere": True}).status_code == 200
    assert [b.get("/api/account").status_code for b in (phone, laptop, sam)] == [401, 401, 200]


def test_the_question_about_a_name_elsewhere_is_answered_once_for_every_browser(site, resend):
    phone, laptop = Browser(site.app).comes_in(resend, ALEX), Browser(site.app).comes_in(resend, ALEX)
    assert phone.get("/api/account").json()["link_asked"] is False
    assert phone.patch("/api/account", json={"link_asked": True}).json()["link_asked"] is True
    said = laptop.get("/api/account").json()
    assert said["link_asked"] is True and said["link_from"] is None
    assert phone.patch("/api/account", json={"link_asked": False}).status_code == 400


def test_when_the_database_is_away_nobody_comes_in(site, resend, monkeypatch):
    from chess_coach import postgres

    site.comes_in(resend, ALEX)

    @contextlib.contextmanager
    def away():
        raise postgres.UnavailableError("no")
        yield

    monkeypatch.setattr(state, "common", away)
    for reply in (site.get("/api/account"), site.get("/api/health"), site.wants_code("sam@example.com")):
        assert reply.status_code == 503 and reply.json()["error"]["code"] == "unavailable"


# ---------- around it ----------


def test_without_a_setting_it_does_not_start(shared, data_dir, monkeypatch):
    from chess_coach import api

    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    monkeypatch.delenv("ALLOWED_EMAIL", raising=False)
    with pytest.raises(RuntimeError, match="ALLOWED_EMAIL"):
        api.create_app()
    for name in signin.NEEDED:
        monkeypatch.setenv(name, "test")
    monkeypatch.setenv("CHESS_COACH_SIGN_UP", "everyone")
    with pytest.raises(RuntimeError, match="CHESS_COACH_SIGN_UP"):
        api.create_app()
    monkeypatch.setenv("CHESS_COACH_STATE", "sqlite")
    with pytest.raises(RuntimeError, match="CHESS_COACH_STATE=postgres"):
        api.create_app()


def test_this_computer_needs_no_sign_in(chat_client):
    found = chat_client.get("/api/health").json()
    assert (found["hosted"], found["signed_in"], found["account"]) == (False, True, None)
    assert chat_client.get("/api/games").status_code == 200
    assert chat_client.post("/api/sign-out").status_code in (404, 405)
    assert chat_client.delete("/api/player/account").status_code in (404, 405)


def test_the_coach_knows_it_is_on_the_internet(site):
    from chess_coach.coach import prompts

    with config.playing_as(None):
        assert "on the internet" in prompts.app_prompt()
