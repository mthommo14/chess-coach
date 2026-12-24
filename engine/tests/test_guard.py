"""Who may ask the server on the player's own computer: its own page, and programs that are no browser."""

import pytest
from fastapi.testclient import TestClient

from chess_coach import server

HERE = "http://localhost:8000"


@pytest.fixture
def client(built, monkeypatch):
    monkeypatch.setenv("CHESS_COACH_WEB_DIR", "/nowhere")
    with TestClient(server.create_app(probe=False), base_url=HERE) as c:
        yield c


def refused(answer) -> bool:
    if answer.status_code != 403:
        return False
    error = answer.json()["error"]
    assert error["code"] == "bad_request" and error["message"].startswith("ChessBrain only answers")
    assert "x-chess-build" in answer.headers
    return True


@pytest.mark.parametrize("host", ["localhost:8000", "127.0.0.1:8000", "localhost", "LOCALHOST:8051"])
def test_it_answers_to_the_names_of_this_computer(client, host):
    assert client.get("/api/games", headers={"Host": host}).status_code == 200


@pytest.mark.parametrize(
    "host", ["evil.example", "evil.example:8000", "localhost.evil.example", "127.0.0.1.evil.example", "", "192.168.1.5"]
)
def test_a_website_that_points_its_name_here_gets_nothing(client, host):
    """Its page then asks from the same address as far as the browser can tell."""
    for path in ("/api/health", "/api/games", "/notices.txt"):
        assert refused(client.get(path, headers={"Host": host, "Sec-Fetch-Site": "same-origin"}))


@pytest.mark.parametrize(
    "headers",
    [
        {"Sec-Fetch-Site": "cross-site", "Origin": "https://evil.example"},
        {"Sec-Fetch-Site": "cross-site"},  # a link or a picture on its page
        {"Sec-Fetch-Site": "same-site", "Origin": "http://localhost:3000"},  # another program on this computer
        {"Origin": "https://evil.example"},
        {"Origin": "http://localhost:3000"},
        {"Origin": "null"},
        {"Origin": "http://[broken"},
    ],
)
def test_another_websites_page_gets_nothing(client, headers):
    assert refused(client.get("/api/health", headers=headers))
    assert refused(client.post("/api/chat/any/interrupt", headers=headers))
    assert client.get("/notices.txt", headers=headers).status_code == 200, "a link to the app itself may be followed"


@pytest.mark.parametrize(
    "headers",
    [
        {},  # the phone app, curl, the start scripts
        {"Sec-Fetch-Site": "none"},  # typed by the player
        {"Sec-Fetch-Site": "same-origin", "Origin": HERE},
        {"Origin": HERE},  # a browser from before Sec-Fetch-Site
        # The page of the Expo dev server, which passes /api on (app/dev/api-proxy.js): on this computer, and on the
        # home network, where browsers send no Sec-Fetch-Site.
        {"Sec-Fetch-Site": "same-origin", "Origin": "http://localhost:8081", "X-Forwarded-Host": "localhost:8081"},
        {"Origin": "http://192.168.1.5:8081", "X-Forwarded-Host": "192.168.1.5:8081"},
        {"Origin": "http://[fe80::1]:8081", "X-Forwarded-Host": "[fe80::1]:8081"},
        {"X-Forwarded-Host": "192.168.1.5:8081"},  # the phone app, by the computer's address in the home network
    ],
)
def test_its_own_page_and_programs_are_answered(client, headers):
    assert client.post("/api/chat/any/interrupt", headers=headers).status_code == 200


@pytest.mark.parametrize(
    "asked",
    ["evil.example:8081", "evil.example", "localhost.evil.example:8081", "192.168.1.5.evil.example:8081", "1.2.3:8081",
     "192.168.1.5:8081/", "evil.example@192.168.1.5:8081", "192.168.1.5:8081, evil.example:8081", ""],
)  # fmt: skip
def test_a_website_that_points_its_name_at_the_dev_server_gets_nothing(client, asked):
    """The dev server passes on whatever name it was asked for. Over plain http a browser then says only the page's
    address, which is that same name, so the name itself has to be one that nobody can point here."""
    for said in ({}, {"Origin": f"http://{asked}"}):
        headers = {"X-Forwarded-Host": asked} | said
        assert refused(client.get("/api/profile", headers=headers))
        assert refused(client.post("/api/chat/any/interrupt", headers=headers))
        assert refused(client.get("/notices.txt", headers=headers))


def test_a_tunnel_is_answered_under_the_name_the_owner_gave(client, monkeypatch):
    phone = {"X-Forwarded-Host": "abc-alex-8081.exp.direct"}
    page = phone | {"Sec-Fetch-Site": "same-origin", "Origin": "https://abc-alex-8081.exp.direct"}
    assert refused(client.get("/api/health", headers=phone))

    monkeypatch.setenv("CHESS_COACH_ALLOWED_HOSTS", "coach.example, Abc-Alex-8081.exp.direct")
    for headers in (phone, page, {"X-Forwarded-Host": "coach.example:8081"}):
        assert client.get("/api/health", headers=headers).status_code == 200
    assert refused(client.get("/api/health", headers={"X-Forwarded-Host": "other-alex-8081.exp.direct"}))
    assert refused(client.get("/api/health", headers=phone | {"Origin": "https://other-alex-8081.exp.direct"}))
    assert refused(client.get("/api/health", headers={"Host": "abc-alex-8081.exp.direct"})), "Host stays as it was"


def test_a_name_with_a_dot_in_front_stands_for_every_name_under_it(client, monkeypatch):
    """Expo gives a tunnel a new name when the old one is taken, so `start.ps1 -Tunnel` names all of them."""
    monkeypatch.setenv("CHESS_COACH_ALLOWED_HOSTS", ".exp.direct")
    assert client.get("/api/health", headers={"X-Forwarded-Host": "new-alex-8081.exp.direct"}).status_code == 200
    for asked in ("exp.direct.evil.example", "evilexp.direct", "exp.direct"):
        assert refused(client.get("/api/health", headers={"X-Forwarded-Host": asked}))
