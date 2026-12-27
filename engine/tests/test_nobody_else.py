"""Nobody on the hosted copy reaches what belongs to somebody else.

Every route the app has, taken from the app itself, is asked with one person's cookie and with everything that is
another person's: their player in the header, and every id of theirs in the address, the query and the body. A route
that is added later is asked the same way without anyone adding it here.
"""

import itertools
import json

import httpx
import pytest
from fastapi.openapi.utils import get_openapi

from chess_coach import accounts_store, config, jobs, players, published, state
from chess_coach.coach import openrouter
from tests import saved, world
from tests.hosted import OWNER, Browser, give_games, give_work, tables
from tests.test_openrouter import covers, rereads, sorts, stream

WORDS = {"alex": "Wombat", "sam": "Numbat", "owner": "Quokka", "friend": "Bilby"}
LAST = [("DELETE", "/api/player/account"), ("POST", "/api/sign-out"), ("DELETE", "/api/account")]  # end the walk
# Everyone's, and changed by anybody who comes: who is signed in, what is counted, and the queue of work.
COMMON = {
    "accounts", "account_players", "account_sessions", "account_links", "sign_in_codes", "sign_in_tries",
    "model_spend", "model_spend_by", "engine_use", "work", "workers",
}  # fmt: skip


@pytest.fixture
def model(monkeypatch):
    """The coach's model, which says `replies` in order and then one word. `sent` is everything it was told."""
    replies, sent = [], []

    def answer(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        sent.append(request.content.decode())
        aside = {sorts: "0", covers: "YES", rereads: "OK"}
        said = next((usual for asks_it, usual in aside.items() if asks_it(body["messages"])), None)
        if said is None and replies:
            return httpx.Response(200, text=replies.pop(0))
        return httpx.Response(200, text=stream({"content": said or "Fine."}, cost=0.001))

    real = openrouter.OpenRouterClient
    monkeypatch.setattr(openrouter, "OpenRouterClient", lambda s, p: real(s, p, transport=httpx.MockTransport(answer)))
    return replies, sent


@pytest.fixture
def two(friend, site, resend, sites, model, monkeypatch):
    """Alex and Sam with everything a player can have, and the owner with two players. Returns Alex's browser, and by
    name each one's player and the ids of what is theirs."""
    monkeypatch.setattr(jobs, "start", lambda kind, args: state.add_job(kind, args)[0])
    sites.chess_com = {"example_alex": [], "example_sam": [], "example_other": []}
    ids, browsers, who = {}, {}, {"owner": None, "friend": friend}
    for name in ("alex", "sam"):
        browsers[name] = Browser(site.app).comes_in(resend, f"{name}@example.com")
        body = {"site": "chess.com", "username": f"example_{name}", "name": WORDS[name]}
        made = browsers[name].post("/api/players", json=body)
        assert made.status_code == 200, made.text
        who[name] = accounts_store.player(made.json()["id"])
        give_games(who[name], WORDS[name])
        ids[name] = give_work(who[name], WORDS[name])
    for name in ("owner", "friend"):
        with config.playing_as(who[name]):
            published.ensure()
            ids[name] = saved.fill(name, WORDS[name])
    return browsers, who, ids


# ---------- asking every route ----------


def _operations(app) -> list[tuple[str, str, dict]]:
    """Every method and path under /api with what it takes, those that end the walk last."""
    whole = get_openapi(title="", version="0", routes=app.routes)
    parts = whole.get("components", {}).get("schemas", {})
    found = [
        (method.upper(), path, _whole(takes, parts))
        for path, ways in whole["paths"].items()
        for method, takes in ways.items()
        if path.startswith("/api")
    ]
    return sorted(found, key=lambda one: LAST.index(one[:2]) if one[:2] in LAST else -1)


def _whole(part, parts: dict, depth: int = 0):
    """A schema with its references put in."""
    if isinstance(part, list):
        return [_whole(one, parts, depth) for one in part]
    if not isinstance(part, dict):
        return part
    if "$ref" in part:
        return _whole(parts[part["$ref"].rsplit("/", 1)[1]], parts, depth + 1) if depth < 12 else {}
    return {key: _whole(value, parts, depth) for key, value in part.items()}


USUAL = {
    "fen": world.START, "start_fen": world.START, "uci": "e2e4", "san": "e4", "move": "e2e4", "message": "Hello",
    "color": "blue", "since": "2026-01-01", "time_zone": "Europe/London", "pgn": "1. e4 e5 *", "username": "sam",
    "email": "alex@example.com", "thread": '{"name": "mine"}',
}  # fmt: skip


ALL, NEEDED = "everything it takes", "only what it needs"


def _like(schema: dict, name: str, theirs: str, which: str = ALL):
    """Something this schema takes, with `theirs` wherever it names a thing. `which` is ALL, NEEDED or the one field
    that is sent besides those that are needed."""
    if "const" in schema:
        return schema["const"]
    if "enum" in schema:
        return schema["enum"][0]
    if options := schema.get("anyOf") or schema.get("oneOf"):
        return _like(options[0], name, theirs, which)
    kind = schema.get("type")
    if kind == "object" or "properties" in schema:
        needed = schema.get("required", [])
        inside = schema.get("properties", {}).items()
        return {
            key: _like(one, key, theirs, ALL if which == key else which)
            for key, one in inside
            if which in (ALL, key) or key in needed
        }
    if kind == "array":
        return [_like(schema.get("items", {}), name, theirs, which)] * max(1, schema.get("minItems", 1))
    if kind in ("integer", "number"):
        return max(1, schema.get("minimum", 1))
    if kind == "boolean":
        return True
    if name in USUAL:
        return USUAL[name]
    return theirs[: schema.get("maxLength", 1000)]


def _body(takes: dict) -> dict | None:
    body = takes.get("requestBody")
    return body["content"]["application/json"]["schema"] if body else None


def _ways(takes: dict) -> list[str]:
    """The ways to ask it: with everything, with what it needs, and with that and one thing more."""
    body = _body(takes) or {}
    return [ALL, NEEDED, *(key for key in body.get("properties", {}) if key not in body.get("required", []))]


def _asked(browser, method: str, path: str, takes: dict, theirs: str, which: str, headers: dict):
    given = {"path": {}, "query": {}}
    for one in takes.get("parameters", []):
        if one["in"] in given and (one["in"] == "path" or one.get("required") or which == ALL):
            given[one["in"]][one["name"]] = _like(one["schema"], one["name"], theirs)
    body = _body(takes)
    sent = _like(body, "", theirs, which) if body else None
    return browser.request(method, path.format(**given["path"]), params=given["query"], json=sent, headers=headers)


def _of_others(text: str, mine: str = "alex") -> list[str]:
    return [word for name, word in WORDS.items() if name != mine and word.lower() in text.lower()]


def _everything(but: str = "") -> dict:
    """What is in the database of everybody but Alex."""
    out = {}
    for name in ("chess_coach", "chess_coach_friend", f"chess_coach_{but}"):
        found = tables(name)
        assert found, name
        out[name] = {table: rows for table, rows in found.items() if name != "chess_coach" or table not in COMMON}
    common = tables("chess_coach")
    out["sam"] = {table: [row for row in common[table] if but in row] for table in ("account_players", "work")}
    with state.common() as con:
        sams = accounts_store.account_of(but) or "nobody"
        sql = "SELECT day, account_id, seconds FROM engine_use WHERE account_id IN ('', ?) ORDER BY 1, 2"
        out["counted for them"] = {
            "engine_use": [tuple(row) for row in con.execute(sql, (sams,))],
            "model_spend_by": con.execute(
                "SELECT count(*) FROM model_spend_by WHERE account_id IS NULL OR account_id = ?", (sams,)
            ).fetchone()[0],
        }
    return out


def test_no_route_answers_about_somebody_elses_player(two, site, supabase):
    browsers, who, ids = two
    alex, sam = browsers["alex"], who["sam"]
    before, objects = _everything(sam.id), {n: b for n, b in supabase.objects.items()}
    supabase.downloads.clear()
    others = {
        "somebody else's": sam.id, "the owner's": "main", "nobody named": None, "from the settings": "friend",
        "made up": "p0000000000", "a schema": f"{sam.id};x", "not an id": "../main",
    }  # fmt: skip
    seen = set()
    for method, path, takes in _operations(site.app):
        if (method, path) in LAST and players._about_nobody(path):
            continue
        for said, named in others.items():
            headers = {players.HEADER: named} if named else {}
            reply = _asked(alex, method, path, takes, ids["sam"]["set"], ALL, headers)
            assert not _of_others(reply.text), (method, path, said)
            if not players._about_nobody(path):
                assert reply.status_code == 404, (method, path, said, reply.text)
                assert reply.json() == {"error": {"code": "not_found", "message": players.NOT_YOURS}}
                seen.add((method, path))
    assert {("GET", "/api/games"), ("POST", "/api/chat"), ("DELETE", "/api/player/account")} < seen and len(seen) > 50
    assert _everything(sam.id) == before and supabase.objects == objects
    fetched = {name.split("/")[0] for name in supabase.downloads}
    assert fetched <= {"shared", who["alex"].id}, "and nobody's games but Alex's were even fetched"


def test_a_talk_of_somebody_elses_is_none_to_go_on_with(two, model):
    browsers, who, ids = two
    headers = {players.HEADER: who["alex"].id}
    reply = browsers["alex"].post(
        "/api/chat", json={"session_id": ids["sam"]["chat"], "message": "Go on"}, headers=headers
    )
    assert reply.status_code == 404 and model[1] == []
    reply = browsers["alex"].post("/api/chat", json={"message": "Hello"}, headers=headers)
    assert reply.status_code == 200 and "Fine." in reply.text
    assert not _of_others("".join(model[1]))


def test_no_id_of_somebody_elses_finds_anything(two, site, supabase, resend, model, monkeypatch):
    """The same with Alex's own player, and everything that is Sam's or the owner's wherever something can be named."""
    monkeypatch.setattr("chess_coach.state.reserve_spend", lambda *_: 1)  # the coach is asked more than a day allows
    monkeypatch.setattr("chess_coach.state.settle_spend", lambda *_: None)
    browsers, who, ids = two
    alex, sam = browsers["alex"], who["sam"]
    headers = {players.HEADER: who["alex"].id}
    before = _everything(sam.id)
    theirs = {n: b for n, b in supabase.objects.items() if n.startswith((sam.id, "main", "friend", "shared"))}
    supabase.downloads.clear()
    # The numbers of games are the same for everybody here, and mean Alex's own.
    named = [sam.id, *(value for key, value in ids["sam"].items() if key != "game"), ids["owner"]["chat"]]
    got: dict[tuple[str, str], set[int]] = {}
    unread: dict[tuple[str, str], str] = {}
    for method, path, takes in _operations(site.app):
        for which, one in itertools.product(_ways(takes), named):
            if (method, path) in LAST and got.get((method, path)):
                break  # once is enough, and there is nothing left to ask again
            reply = _asked(alex, method, path, takes, one, which, headers)
            assert not _of_others(reply.text), (method, path, one, reply.text)
            assert reply.status_code < 500 or reply.status_code == 503, (method, path, one, reply.text)
            got.setdefault((method, path), set()).add(reply.status_code)
            if reply.status_code == 400:
                unread[method, path] = reply.text
        if (method, path) == ("POST", "/api/sign-out"):
            alex.comes_in(resend, "alex@example.com")
    assert _everything(sam.id) == before
    assert {n: supabase.objects.get(n) for n in theirs} == theirs
    assert not [name for name in supabase.downloads if name.startswith((sam.id, "main", "friend"))]
    assert not _of_others("".join(model[1])), "nor was the model told anything of theirs"
    # What was only turned away for how it was put has not been asked at all.
    never = {way: unread[way] for way, codes in got.items() if codes == {400} and "is not valid" in unread[way]}
    assert not never
    for way in (("GET", "/api/chat/{session_id}"), ("GET", "/api/walks/{walk_id}"), ("GET", "/api/lessons/{lesson_id}"),
                ("GET", "/api/puzzle-sets/{set_id}"), ("GET", "/api/jobs/{job_id}")):  # fmt: skip
        assert got[way] == {404}, way


def test_alex_does_see_what_is_alexs(two, site):
    """Or the two tests above would pass with a server that shows nothing to anybody."""
    browsers, who, ids = two
    for name in ("alex", "sam"):
        browser, headers = browsers[name], {players.HEADER: who[name].id}
        for path in ("/api/puzzle-sets", f"/api/lessons/{ids[name]['lesson']}", "/api/games", "/api/player",
                     f"/api/chat/{ids[name]['chat']}", f"/api/walks/{ids[name]['walk']}", "/api/notes",
                     "/api/threads"):  # fmt: skip
            reply = browser.get(path, headers=headers)
            assert reply.status_code == 200 and WORDS[name] in reply.text, (name, path)
            assert not _of_others(reply.text, name)
        assert [one["id"] for one in browser.get("/api/health").json()["players"]] == [who[name].id]


def test_the_coachs_tools_find_nothing_of_somebody_elses(two, site):
    """The model can be talked into asking for anything, so its tools get everything of Sam's too."""
    from chess_coach.coach import tools

    browsers, who, ids = two
    sam = who["sam"]
    before = _everything(sam.id)
    named = [sam.id, *(value for key, value in ids["sam"].items() if key != "game")]
    offered = tools.specs("app")
    assert len(offered) > 15
    worked = set()
    session = accounts_store.session(browsers["alex"].token)
    with accounts_store.acting_as(session), config.playing_as(who["alex"]):
        players.have_data()
        for spec, one in itertools.product(offered, named):
            args = _like(spec.schema, "", one)
            if "sql" in args:
                args["sql"] = f"SELECT * FROM chess_coach_{sam.id}.chat_sessions"
            try:
                said = json.dumps(spec.run(args, None), default=str)
                worked.add(spec.name)
            except Exception as err:
                said = str(err)
            assert not _of_others(said), (spec.name, one, said)
    assert worked and _everything(sam.id) == before


def test_the_owner_does_not_see_the_players_of_others_either(two, site, resend):
    _, who, _ = two
    owner = Browser(site.app).comes_in(resend, OWNER)
    assert [one["id"] for one in owner.get("/api/health").json()["players"]] == ["main", "friend"]
    for name in ("alex", "sam"):
        reply = owner.get("/api/games", headers={players.HEADER: who[name].id})
        assert reply.status_code == 404 and reply.json()["error"]["message"] == players.NOT_YOURS
    assert owner.get("/api/games").status_code == 200


def test_work_outside_a_request_has_nobody_to_guess(site):
    """Whoever forgets to say who asks gets an error and not the owner's players."""
    with pytest.raises(accounts_store.NobodySignedInError):
        players.find("main")
    with pytest.raises(config.NobodyChosenError):
        state.list_sets()
