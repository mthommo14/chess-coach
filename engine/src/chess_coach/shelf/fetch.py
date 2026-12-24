"""`chess-coach shelf fetch`: the free texts that `sources.json` names, downloaded and kept as they came.

One request at a time with a pause after it, and nothing about who asks. Project Gutenberg wants programs to use a
mirror, so its books come from one. A text whose bytes are not the ones it was cut from is an error: the passages
in `chosen.json` are found by their words, and a wiki page is asked for in the version that was read.
"""

import hashlib
import json
import os
import time
import urllib.request
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from chess_coach.shelf import passages

SOURCES = Path(__file__).with_name("sources.json")
USER_AGENT = "chess-shelf/1.0 (reads a few public-domain chess books, one request at a time)"
PAUSE = 2.0  # seconds after every request


@dataclass(frozen=True)
class File:
    name: str
    url: str
    sha256: str


@dataclass(frozen=True)
class Source:
    """One text. `free` says why it may be used and how sure that is, `beware` what not to believe it about."""

    id: str
    kind: str  # book or wiki
    reader: str  # a name in `cut.READERS`
    title: str
    author: str
    year: int
    licence: str
    free: str
    page: str  # where a person reads about it
    good_for: str
    beware: str
    credit: str
    files: tuple[File, ...]


@lru_cache(maxsize=1)
def sources() -> dict[str, Source]:
    found = json.loads(SOURCES.read_text(encoding="utf-8"))["sources"]
    return {s["id"]: Source(**{**s, "files": tuple(File(**f) for f in s["files"])}) for s in found}


def folder(source: Source) -> Path:
    return passages.folder() / "originals" / source.id


def run(only: str = "") -> None:
    wanted = [s for s in sources().values() if s.id.startswith(only)]
    if not wanted:
        raise SystemExit(f"No source starts with {only!r}. There are: {', '.join(sources())}.")
    for source in wanted:
        new = sum(_fetch(source, file) for file in source.files)
        print(f"{source.id}: {len(source.files)} files, {new} of them new")


def _fetch(source: Source, file: File) -> bool:
    path = folder(source) / file.name
    if path.exists():
        return False
    asked = urllib.request.Request(file.url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(asked, timeout=120) as answer:
            body = answer.read()
    finally:
        time.sleep(PAUSE)
    if hashlib.sha256(body).hexdigest() != file.sha256:
        raise SystemExit(f"{file.url} is not the text it was when the passages were chosen, so it was not kept.")
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(f"{path.name}.part")
    part.write_bytes(body)
    os.replace(part, path)
    return True
