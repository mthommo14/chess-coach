"""What the server sends besides the API and the app itself."""

import json
import re
import shutil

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
    with TestClient(server.create_app(probe=False)) as client:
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
    [line] = [ln for ln in script.splitlines() if ln.startswith("cp ") and "NOTICE.md" in ln]
    root = tmp_path / "root"
    root.mkdir()
    for name in re.findall(r'"\$root/([^"]+)"', line):
        shutil.copy(ROOT / name, root)
    monkeypatch.setattr(web, "ROOT", root)
    text = notices(monkeypatch)
    for words in SAYS:
        assert words in text


@pytest.mark.parametrize(
    ("path", "page"), [("/notices.txt", False), ("/api/health", False), ("/fonts/a.woff2", False), ("/games/1", True)]
)
def test_the_hosted_site_answers_every_other_address_with_the_app(path, page):
    [rule] = json.loads((ROOT / "hosting" / "vercel.json").read_text())["rewrites"]
    assert bool(re.fullmatch(rule["source"], path)) is page
