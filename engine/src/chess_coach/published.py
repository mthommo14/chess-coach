"""The analysis data on its way from this computer to the hosted copy, through a private Supabase bucket.

`chess-coach publish` uploads what the API reads. Each player has a shelf in the bucket, a prefix with their id, for
their analysed games and rating, and `shared/` holds what is the same for everyone: the opening book and a part of the
Lichess library. Each file is stored compressed under a name that carries a hash of its contents, and the shelf's
`manifest.json`, written last, says which files belong together, so a reader never sees half of a new version. The
shared manifest also has each player's coaching settings, because the app needs their time zone before their games.

The hosted copy fetches the files into its temporary folder when the first signed-in request arrives, and looks for a
newer manifest once a minute. The player of an account that has no games yet, or no longer, has an empty file there.
The library is fetched only when something needs it, because it is the largest file and most visits do without it.

The players of the accounts are not in `chess-coach publish`. The worker (`worker.py`) puts each on a shelf of their
own with `publish_player`, a version after every part of its work, and touches nobody else's shelf and nothing in
`shared/`. The queue says which version is out (`work_queue.version`), so the hosted copy fetches it at the next request
and not up to a minute later.
"""

import contextlib
import gzip
import hashlib
import json
import logging
import os
import shutil
import sqlite3
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import httpx

from chess_coach import accounts_store, config, db, players, supabase, work_queue
from chess_coach.config import coach_db, library_db, raw_dir

log = logging.getLogger("chess_coach.published")

MANIFEST = "manifest.json"
CHECK_SECONDS = 60.0  # how often the hosted copy looks for a newer version
MISSED_SECONDS = 10.0  # before a newer version that could not be fetched is asked for again
KEEP_SECONDS = 365 * 86400  # a file's name changes with its contents, so it may be cached for as long as anyone likes


class NotPublishedError(RuntimeError):
    """The hosted copy has no data to show, or could not fetch it."""


class NothingYetError(NotPublishedError):
    """The bucket was asked and has nothing for this player. One of an account then has an empty `coach.duckdb` here, so
    everything can be read for them and is empty. Storage that cannot be reached is no reason for this one."""


@dataclass(frozen=True)
class File:
    name: str
    path: Callable[[], Path]
    required: bool = True
    keep: bool = False  # the hosted copy adds to it, so a newer version does not replace it


SHARED = "shared"


def _files(shelf: str) -> list[File]:
    """What a shelf holds. A player's paths are those of whoever `config.playing_as` names."""
    from chess_coach import lessons, openings

    if shelf == SHARED:
        return [
            File("openings.parquet", openings.book_parquet),
            File("evals.sqlite", lessons.evals_db, required=False, keep=True),
        ]
    return [File("coach.duckdb", coach_db), File("stats.json", lambda: raw_dir() / "stats.json", required=False)]


def _own_shelf() -> str:
    chosen = config.player()
    return chosen.id if chosen else players.USUAL


LIBRARY = File("library.duckdb", library_db, required=False)


# ---------- publishing ----------


def _pack(shelf: str, name: str, path: Path) -> tuple[dict, bytes]:
    with path.open("rb") as file:  # one open file, so a rebuild that swaps it meanwhile does no harm
        body, changed = file.read(), os.fstat(file.fileno()).st_mtime
    if path.suffix == ".sqlite":  # SQLite writes into the file, so ask it for a copy that is whole
        with contextlib.closing(sqlite3.connect(path)) as con:
            body = con.serialize()
    digest = hashlib.sha256(body).hexdigest()
    packed = gzip.compress(body, 6, mtime=0)
    entry = {"object": f"{shelf}/{name}.{digest[:16]}.gz", "sha256": digest, "bytes": len(body),
             "packed_bytes": len(packed), "changed": changed}  # fmt: skip
    return entry, packed


def _those_published() -> list[config.Player | None]:
    """The usual player and those from the settings, who are the ones the hosted copy knows. Somebody who was added in
    the app stays on this computer."""
    return [None, *players.more()]


def publish(with_library: bool = True) -> dict[str, dict]:
    """Upload what changed for every player. Returns each shelf's manifest."""
    everyone = _those_published()
    for who in everyone:
        with config.playing_as(who):
            try:
                db.ready()
            except db.DatabaseMissingError as err:
                message = f"There is nothing to publish yet for {_own_shelf()}: analyse their games first."
                raise SystemExit(message) from err
    supabase.make_private_bucket()
    out = {SHARED: _publish(SHARED, with_library)}
    for who in everyone:
        with config.playing_as(who):
            out[_own_shelf()] = _publish(_own_shelf())
    return out


def publish_player() -> str:
    """Upload what changed for the chosen player, who has an account. Returns the version, for `work_queue.show`."""
    chosen = config.player()
    if chosen is None or not chosen.added_here:
        raise ValueError("Only an account's player is published by themselves.")
    return _publish(chosen.id)["version"]


def remove(player_id: str) -> None:
    """Take everything of an account's player off the site: first the manifest, so that nobody is told of a file that
    is gone. It can be done again after it was cut short. Raises what `supabase` raises when the storage is away."""
    if not accounts_store.is_theirs(player_id):
        raise ValueError(f"The shelf {player_id} is not an account's.")
    there = supabase.names(player_id)
    supabase.delete([f"{player_id}/{MANIFEST}"] if MANIFEST in there else [])
    supabase.delete(sorted(f"{player_id}/{name}" for name in there if name != MANIFEST))


def _version_file() -> Path:
    return config.data_dir() / "shelf.version"


def version_here() -> str | None:
    """Which version of their shelf the chosen player's tables on a worker's disk go back to."""
    path = _version_file()
    return path.read_text(encoding="utf-8") if path.exists() else None


def keep_version(version: str) -> None:
    """The tables here are that version, and what a worker finds from now on comes on top of it."""
    _version_file().write_text(version, encoding="utf-8")


def bring_back(version: str | None) -> None:
    """Have on a worker's disk what is on the chosen player's shelf, in the place of what is here of them. The games as
    their site sent them can be as old as the tables were, so they go too and are fetched again. With None nothing is
    out, or not any more, and nothing stays here. When the bucket has lost what was out, all that is here stays."""
    import duckdb

    shelf = _Shelf(_own_shelf())
    stored = supabase.download(f"{shelf.name}/{MANIFEST}") if version else None
    if version and stored is None:
        return
    for folder in (config.parquet_dir(), config.data_dir() / "raw"):
        if folder.exists():
            shutil.rmtree(folder)
    for path in (_version_file(), coach_db()):
        path.unlink(missing_ok=True)
    if stored is None:
        return
    entries = json.loads(stored)["files"]
    for file in _files(shelf.name):
        if file.name in entries:
            shelf.place(file, entries[file.name])
    config.parquet_dir().mkdir(parents=True)
    with contextlib.closing(duckdb.connect(str(coach_db()), read_only=True)) as con:
        for name, file in db.files().items():
            target = str(config.parquet_dir() / file).replace("'", "''")
            with contextlib.suppress(duckdb.CatalogException):  # it is from before there was such a table
                con.execute(f"COPY {name} TO '{target}' (FORMAT parquet)")
    keep_version(version)


def _publish(shelf: str, with_library: bool = False) -> dict:
    """Upload what changed on one shelf, then the manifest that names it."""
    stored = supabase.download(f"{shelf}/{MANIFEST}")
    before = json.loads(stored) if stored else {"files": {}, "library": None}
    there = {f"{shelf}/{name}" for name in supabase.names(shelf)}
    files = {}
    for file in _files(shelf):
        if not file.path().exists():
            if file.required:
                raise SystemExit(f"{file.path()} is missing: run `chess-coach refresh` first.")
            continue
        entry, packed = _pack(shelf, file.name, file.path())
        _store(entry, packed, there)
        files[file.name] = entry
    part = before["library"]
    if with_library and library_db().exists():
        part = _publish_library(part, there)
    version = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()[:16]
    manifest = {"published_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"), "version": version, "files": files,
                "library": part}  # fmt: skip
    if shelf == SHARED:
        manifest["players"] = _coaching_settings()
    body = json.dumps(manifest, indent=1).encode()
    supabase.upload(f"{shelf}/{MANIFEST}", body, "application/json", cache_seconds=0)
    # The version before stays, for a copy that has just read the old manifest.
    current = {f"{shelf}/{MANIFEST}", *_objects(manifest), *_objects(before)}
    supabase.delete(sorted(n for n in there if n not in current))
    return manifest


def _coaching_settings() -> dict[str, dict]:
    out = {}
    for who in _those_published():
        with config.playing_as(who):
            out[_own_shelf()] = config.coaching().settings()
    return out


def _publish_library(part: dict | None, there: set[str]) -> dict:
    """The part of the library that suits every player's rating, or every level on a site that anyone can join. It is
    made anew only when that changes."""
    from chess_coach import library, queries

    ratings = []
    for who in _those_published():
        with config.playing_as(who):
            ratings.append(queries.rapid_rating())
    wanted = library.part_for(*ratings, everyone=accounts_store.sign_up() == "open")
    if part and part["part"] == wanted and part["file"]["object"] in there:
        return part
    target = library_db().with_name(f"library.part-{os.getpid()}.duckdb")
    try:
        about = library.write_part(target, wanted)
        entry, packed = _pack(SHARED, LIBRARY.name, target)
    finally:
        target.unlink(missing_ok=True)
    _store(entry, packed, there)
    return {"part": wanted, "file": entry} | about


def _objects(manifest: dict) -> list[str]:
    part = manifest["library"]
    return [e["object"] for e in manifest["files"].values()] + ([part["file"]["object"]] if part else [])


def _store(entry: dict, packed: bytes, there: set[str]) -> None:
    if entry["object"] not in there:
        supabase.upload(entry["object"], packed, "application/gzip", cache_seconds=KEEP_SECONDS)


def run(with_library: bool = True) -> None:
    manifests = publish(with_library)
    print(f"Published to the private bucket {supabase.bucket()}:")
    for shelf, manifest in manifests.items():
        for name, entry in manifest["files"].items():
            _print_size(shelf, name, entry)
    part = manifests[SHARED]["library"]
    if part:
        _print_size(SHARED, LIBRARY.name, part["file"])
        print(f"The library is {part['puzzles']:,} of {part['of']:,} puzzles. {part['left_out']}")
    else:
        print("  No Lichess library, so the hosted copy only has puzzles from the players' own games.")


def _print_size(shelf: str, name: str, entry: dict) -> None:
    size = f"{entry['bytes'] / 1e6:6.1f} MB, {entry['packed_bytes'] / 1e6:.1f} MB to fetch"
    print(f"  {f'{shelf}/{name}':30s} {size}")


# ---------- fetching ----------

_library_lock = threading.Lock()


class _Shelf:
    """One shelf's files on this computer, as its manifest last named them."""

    def __init__(self, name: str):
        self.name = name
        self.lock = threading.Lock()
        self.manifest: dict | None = None
        self.placed: dict[str, str] = {}  # each file here and the hash it has
        self.checked_at = 0.0
        self.heard: str | None = None  # the version the queue named when this was fetched
        self.missed_at = -MISSED_SECONDS
        self.whose: tuple[str | None, str] | None = None  # the account the files here are from, for an account's player
        self.is_empty = False

    def belong_to(self, player: config.Player) -> None:
        """What is here is from this account on Chess.com or Lichess, or else it is fetched anew. Another copy of the
        program may have unlinked the one before, and its games are not shown for a moment longer."""
        whose = (player.site, player.username)
        with self.lock:
            if self.whose != whose:
                self.manifest, self.placed, self.is_empty, self.whose = None, {}, False, whose
            if not player.username:
                self._empty()
                raise NothingYetError("This player has no account to fetch games from.")

    def ensure_version(self, version: str | None) -> None:
        """The same as `ensure`, but a version that was not named before is fetched at once. The manifest goes up before
        its version is named, so whoever hears of one finds it, or a newer one. With None nothing is shown, whatever the
        bucket still has: nothing was published yet, or it was of an account that was unlinked."""
        if version is None:
            with self.lock:
                self._empty()
            raise NothingYetError("Nothing has been published yet.")
        if self.manifest is not None and version == self.heard:
            self.ensure()
            return
        if self.manifest is not None and time.monotonic() - self.missed_at < MISSED_SECONDS:
            return
        with self.lock:
            if self.manifest is not None and version == self.heard:  # another request has fetched it
                return
            try:
                self._update(timeout=20)
            except NotPublishedError as err:
                if self.manifest is None:
                    raise
                log.warning("could not fetch the newer data: %s", err)  # what is here still works
                self.missed_at = time.monotonic()
                return
            self.heard, self.checked_at = version, time.monotonic()

    def _empty(self) -> None:
        """Nothing of the chosen player's is here. A file that changes tells the review cache that it is new."""
        self.manifest, self.placed = None, {}
        if self.is_empty and coach_db().exists():
            return
        try:
            shutil.rmtree(config.data_dir() / "raw", ignore_errors=True)
            coach_db().parent.mkdir(parents=True, exist_ok=True)
            fresh = coach_db().with_name("coach.duckdb.new")
            shutil.copyfile(db.empty_db(), fresh)
            os.replace(fresh, coach_db())
        except OSError as err:
            raise NotPublishedError(f"The empty tables could not be put here: {err}") from err
        self.is_empty = True

    def ensure(self) -> None:
        """The first call waits for the data; later ones look for a newer version now and then."""
        if self.manifest is None:
            wanted_at = time.monotonic()
            with self.lock:
                if self.manifest is None:
                    if self.is_empty and self.checked_at > wanted_at:  # one screen asks for many things at once
                        raise NothingYetError("Nothing has been published yet.")
                    self.checked_at = time.monotonic()
                    self._update(timeout=20)
            return
        if time.monotonic() - self.checked_at < CHECK_SECONDS or not self.lock.acquire(blocking=False):
            return
        try:
            self.checked_at = time.monotonic()
            self._update(timeout=5)
        except NothingYetError:
            if self.manifest is None:  # what was here is gone
                raise
        except NotPublishedError as err:
            log.warning("could not look for newer data: %s", err)  # what is here still works
        finally:
            self.lock.release()

    def _update(self, timeout: float) -> None:
        try:
            stored = supabase.download(f"{self.name}/{MANIFEST}", timeout=timeout)
            if stored is None:
                chosen = config.player()
                if chosen and chosen.added_here and chosen.id == self.name:
                    self._empty()
                raise NothingYetError("Nothing has been published yet.")
            manifest = json.loads(stored)
            for file in _files(self.name):
                entry = manifest["files"].get(file.name)
                if entry and not (file.keep and file.path().exists()):
                    self.place(file, entry)
        except (httpx.HTTPError, supabase.StorageError, OSError, ValueError) as err:
            raise NotPublishedError(f"The data could not be fetched: {err or type(err).__name__}") from err
        self.manifest, self.is_empty = manifest, False

    def place(self, file: File, entry: dict) -> None:
        # The time it was made here says when the games were last fetched, and tells the review cache it is new.
        times = (entry["changed"], entry["changed"])
        path = file.path()
        if self.placed.get(file.name) == entry["sha256"]:
            os.utime(path, times)  # the site was asked again, and had nothing new
            return
        body = _unpacked(entry)
        path.parent.mkdir(parents=True, exist_ok=True)
        fresh = path.with_name(f"{path.name}.new")
        fresh.write_bytes(body)
        if file.name == "coach.duckdb":  # it may be from an older version of the program than this one
            db.rescore(fresh)
        os.utime(fresh, times)
        os.replace(fresh, path)
        self.placed[file.name] = entry["sha256"]
        if file.name == "openings.parquet":
            from chess_coach import openings

            openings.book.cache_clear()


def _unpacked(entry: dict) -> bytes:
    packed = supabase.download(entry["object"])
    if packed is None:
        raise NotPublishedError(f"{entry['object']} is named in the manifest but missing.")
    body = gzip.decompress(packed)
    if hashlib.sha256(body).hexdigest() != entry["sha256"]:
        raise NotPublishedError(f"{entry['object']} is damaged.")
    return body


_shelves: dict[str, _Shelf] = {}
_shelves_lock = threading.Lock()


def _shelf(name: str) -> _Shelf:
    with _shelves_lock:
        return _shelves.setdefault(name, _Shelf(name))


def ensure() -> None:
    """Have the published data of the chosen player here, and what all players share."""
    chosen, own = config.player(), _shelf(_own_shelf())
    _shelf(SHARED).ensure()
    if chosen is None or not chosen.added_here:
        own.ensure()
        return
    own.belong_to(chosen)
    try:
        version = work_queue.version(chosen.id)
    except _database_away() as err:
        log.warning("the queue did not say which version is out: %s", type(err).__name__)
        own.ensure()  # which looks for itself, once a minute
        return
    own.ensure_version(version)


def _database_away() -> type[Exception]:
    from chess_coach import postgres  # which this computer may not have

    return postgres.UnavailableError


def put_away(player_id: str) -> None:
    """Take what was fetched for this player off this computer. It is no longer in the bucket either."""
    folder = config.shared_dir() / "players" / player_id
    with _shelf(player_id).lock:
        shutil.rmtree(folder / "raw", ignore_errors=True)
        (folder / "coach.duckdb").unlink(missing_ok=True)
    with _shelves_lock:
        _shelves.pop(player_id, None)


def ensure_shared() -> None:
    """Have what all players share here, and with it who they are and their time zones. No games are fetched."""
    _shelf(SHARED).ensure()


def coaching() -> config.Coaching:
    """The published coaching settings of the chosen player: none of them before anything was published. An account's
    player has their own in the accounts' tables."""
    chosen = config.player()
    if chosen and chosen.added_here:
        return chosen.coaching
    named = (_shelf(SHARED).manifest or {}).get("players", {})
    return config.Coaching.read(named.get(_own_shelf(), {}))


def _library_part() -> dict | None:
    return (_shelf(SHARED).manifest or {}).get("library")


def ensure_library() -> None:
    """Fetch the published part of the Lichess library. Without it, puzzles come from the player's own games."""
    part = _library_part()
    if part is None:
        return
    with _library_lock:
        try:
            _shelf(SHARED).place(LIBRARY, part["file"])
        except (NotPublishedError, httpx.HTTPError, supabase.StorageError, OSError) as err:
            log.warning("could not fetch the puzzle library: %s", err or type(err).__name__)


def library_puzzles() -> int:
    """How many library puzzles were published, without fetching them."""
    part = _library_part()
    return part["puzzles"] if part else 0


def library_from() -> int:
    """The rating that the published puzzles begin at."""
    part = _library_part()
    return part["part"]["low"] if part else 0


def forget() -> None:
    """Start again as a new copy would, for the tests."""
    with _shelves_lock:
        _shelves.clear()
