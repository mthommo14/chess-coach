"""The process of one job as the worker starts it, with stand-ins for the sites, the bucket and Stockfish. It is a
program of its own: `python -m tests.worker_child worker --job <id>`."""

import json
import os
import sys
import time
from collections.abc import MutableMapping
from pathlib import Path

NOW = 1_797_000_000
MOVES = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. Nxf7 Kxf7"


class OnDisk(MutableMapping):
    """The bucket's objects as files, for several processes."""

    def __init__(self, folder: Path):
        self.folder = folder

    def _file(self, name: str) -> Path:
        return self.folder / name.replace("/", "~")

    def __getitem__(self, name: str) -> bytes:
        try:
            return self._file(name).read_bytes()
        except FileNotFoundError as err:
            raise KeyError(name) from err

    def __setitem__(self, name: str, body: bytes) -> None:
        self._file(name).write_bytes(body)

    def __delitem__(self, name: str) -> None:
        self._file(name).unlink()

    def __iter__(self):
        return iter([path.name.replace("~", "/") for path in self.folder.iterdir()])

    def __len__(self) -> int:
        return len(list(self.folder.iterdir()))


def games_of(username: str, count: int = 12) -> list[dict]:
    from tests.sites_fake import chess_com_game

    return [chess_com_game(100 + i, username, "opp", NOW - i * 3600, "rapid", MOVES) for i in range(count)]


def evaluate(_engine, board, _depth):
    """No Stockfish: every fourth position is bad for White, so there are mistakes to name."""
    return (-250 if board.ply() % 4 == 1 else 30), None, list(board.legal_moves)[:1]


def main() -> None:
    from chess_coach import fullspeed

    fullspeed.ask()  # as the command does, before the packages load
    import httpx
    from psycopg.conninfo import conninfo_to_dict

    from chess_coach import analyse, cli, endpoints, newcomer, openings, postgres, puzzles, supabase, worker
    from tests.sites_fake import Sites
    from tests.supabase_fake import Supabase

    told = json.loads(os.environ["CHESS_COACH_TEST_CHILD"])
    postgres.settings = lambda: conninfo_to_dict(os.environ["CHESS_COACH_TEST_PG"])
    bucket = Supabase()
    bucket.objects, bucket.buckets = OnDisk(Path(told["bucket"])), {"chess-coach": False}
    real = supabase.client.__wrapped__()
    real._transport = httpx.MockTransport(bucket)
    supabase.client = lambda: real
    sites = Sites()
    sites.chess_com = {name: games_of(name.title()) for name in told["names"]}
    endpoints.urllib.request.urlopen = sites
    newcomer.PARTS = tuple(told["parts"])

    def no_network(force=False):
        raise OSError("no network")

    openings.download = no_network
    puzzles.run = lambda workers, on_progress: None
    noted, hold = Path(told["noted"]), Path(told["hold"])

    def noting(engine, board, depth):
        """Notes each look at a game that it begins, and stays at the next when `let_through` of them are noted."""
        if board.ply() == 1:
            with noted.open("a", encoding="utf-8") as file:
                file.write(f"{os.getpid()} {depth}\n")
        while hold.exists() and len(noted.read_text(encoding="utf-8").splitlines()) > told["let_through"]:
            time.sleep(0.05)
        return evaluate(engine, board, depth)

    analyse.evaluate = noting
    worker.PROGRAM = "tests.worker_child"
    cli.main(sys.argv[1:])


if __name__ == "__main__":
    main()
