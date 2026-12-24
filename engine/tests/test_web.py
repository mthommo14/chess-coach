"""What the server sends besides the API and the app itself."""

import json
import re
import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from chess_coach import config, server, web

ROOT = config.ENGINE_ROOT.parent
SAYS = (
    "ChessBrain, in the repository Chess Coach",  # NOTICE.md
    "GNU AFFERO GENERAL PUBLIC LICENSE",  # ours
    "Copyright (c) 2026 T3 Tools Inc.",  # what the app copied
    "SIL OPEN FONT LICENSE",
)


def notices(monkeypatch) -> str:
    monkeypatch.setenv("CHESS_COACH_WEB_DIR", "/nowhere")
    with TestClient(server.create_app(probe=False), base_url="http://localhost") as client:
        answer = client.get("/notices.txt")
    assert answer.status_code == 200 and answer.headers["content-type"] == "text/plain; charset=utf-8"
    return answer.text


def test_the_licences_are_served_as_plain_text(built, monkeypatch):
    text = notices(monkeypatch)
    for words in SAYS:
        assert words in text


def test_the_hosted_copy_has_them_too(built, tmp_path, monkeypatch):
    """Laid out as scripts/deploy.sh does it: these files, side by side, and nothing of the app but what it built."""
    script = (ROOT / "scripts" / "deploy.sh").read_text()
    _, _, after = script.partition("# What the site shows at /notices.txt.\n")
    lines, _, _ = after.partition("\nfind ")
    root = tmp_path / "root"
    root.mkdir()
    for name in re.findall(r'"\$root/([^"]+)"', lines):
        shutil.copy(ROOT / name, root)
    monkeypatch.setattr(web, "ROOT", root)
    text = notices(monkeypatch)
    for words in SAYS:
        assert words in text


@pytest.fixture
def built_app(tmp_path, monkeypatch):
    """A page with one script, as the export lays it out, and somebody else's file beside it."""
    root = tmp_path / "dist"
    (root / "_expo").mkdir(parents=True)
    (root / "index.html").write_text("the page")
    (root / "_expo" / "a.js").write_text("the script")
    (tmp_path / "secret.txt").write_text("secret")
    monkeypatch.setenv("CHESS_COACH_WEB_DIR", str(root))
    return root


@pytest.fixture
def site(built, built_app):
    with TestClient(server.create_app(probe=False), base_url="http://localhost:8051") as client:
        yield client


def test_the_app_is_served_and_its_own_addresses_get_the_page(site):
    script = site.get("/_expo/a.js")
    assert script.text == "the script" and "immutable" in script.headers["cache-control"]
    for path in ("/", "/games/1", "/index.html"):
        page = site.get(path)
        assert page.text == "the page" and page.headers["cache-control"] == "no-cache"
    assert site.get("/_expo/b.js").status_code == 404


def test_nothing_in_an_address_reaches_the_disk(site, built_app, monkeypatch):
    """On Windows two backslashes at the start are another computer, which would be asked with the player's account."""
    site.get("/")
    asked = []
    for look in ("is_file", "resolve", "stat", "open"):
        real = getattr(Path, look)
        monkeypatch.setattr(Path, look, lambda self, *a, real=real, **kw: asked.append(self) or real(self, *a, **kw))
    for path in ("%5C%5Cexample%5Cshare%5Cx.txt", "/example/share", "..%2Fsecret.txt", "..%5Csecret.txt",
                 "C:%5CWindows%5Cwin.ini", "_expo%5Ca.js"):  # fmt: skip
        assert site.get(f"/{path}").text == "the page", path
    assert asked and all(file.is_relative_to(built_app) for file in asked)


def test_a_page_that_is_built_again_is_served_without_a_restart(site, built_app):
    before = site.get("/api/health")
    assert before.json()["build"] == before.headers["x-chess-build"] == site.get("/").headers["x-chess-build"]
    (built_app / "_expo" / "a.js").unlink()
    (built_app / "_expo" / "b.js").write_text("the new script")
    (built_app / "index.html").write_text("the new page")
    assert site.get("/").text == "the new page" and site.get("/_expo/b.js").text == "the new script"
    assert site.get("/_expo/a.js").status_code == 404
    after = site.get("/api/games/nobody")
    assert after.status_code == 404 and after.headers["x-chess-build"] != before.headers["x-chess-build"]


@pytest.mark.parametrize(
    ("path", "page"), [("/notices.txt", False), ("/api/health", False), ("/fonts/a.woff2", False), ("/games/1", True)]
)
def test_the_hosted_site_answers_every_other_address_with_the_app(path, page):
    [rule] = json.loads((ROOT / "hosting" / "vercel.json").read_text())["rewrites"]
    assert bool(re.fullmatch(rule["source"], path)) is page
