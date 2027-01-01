"""Signs of life, for whoever watches the hosted copy from outside (docs/operations.md, "Get a message when something
stops").

- `tell` calls an address that sends its owner a message when it has not been called for a while. The worker does that
  while it works, and the backup when it is made.
- `database_answers` is behind `GET /api/health?database=true`, which anybody may ask. So the database is asked once in
  a while, however many ask for it.
"""

import contextlib
import logging
import os
import selectors
import threading
import time
from concurrent.futures import Future

import httpx

from chess_coach import config, state

log = logging.getLogger("chess_coach.alive")

WORKER = "CHESS_COACH_WORKER_ALIVE_URL"
BACKUP = "CHESS_COACH_BACKUP_ALIVE_URL"
KEEP = 10.0  # seconds that an answer about the database holds
LONGEST = 18.0  # seconds that a question may take: more than the next two together, which say what went wrong
CONNECT = 10  # seconds to connect, for each address that the database has
ANSWER = 5.0  # seconds for the answer after that

_unheard: set[str] = set()  # the settings whose address did not answer the last time
_asking = threading.Lock()
_said: tuple[float, bool] | None = None  # when the database was asked, and whether it answered


def tell(setting: str) -> None:
    """Call the address that this setting names, if it names one. Nothing that goes wrong with it is an error here, and
    it is said once. The address itself is never said: whoever has it can give the sign of life."""
    address = os.environ.get(setting, "").strip()
    if not address:
        return
    try:
        httpx.get(address, timeout=5).raise_for_status()
        _unheard.discard(setting)
    except (httpx.HTTPError, httpx.InvalidURL) as err:
        if setting not in _unheard:
            log.warning("the address in %s did not take the sign of life: %s", setting, type(err).__name__)
        _unheard.add(setting)


def database_answers() -> bool:
    global _said
    with _asking:
        if _said is None or time.monotonic() - _said[0] > KEEP:
            answers = _ask_in_time()
            _said = time.monotonic(), answers
        return _said[1]


def _ask_in_time() -> bool:
    """Finding the addresses of the database has no limit, and it may have several. So the question waits in a thread of
    its own, and one that still waits says nothing about the next."""
    question: Future[bool] = Future()
    threading.Thread(target=_answer, args=(question,), name="asking the database", daemon=True).start()
    try:
        return question.result(LONGEST)
    except TimeoutError:
        log.warning("the state database did not answer in %d seconds", LONGEST)
        return False


def _answer(question: Future[bool]) -> None:
    try:
        question.set_result(_ask())
    except Exception as err:
        question.set_exception(err)


def _ask() -> bool:
    """On a new connection. One that the site keeps may have been lost without a word, while the database is well, and a
    question that waits would keep one of the few that everybody needs.

    psycopg waits for an answer without a limit, and the pooler lets people in also when the database behind it has
    frozen. So the wait is done here, and the connection is closed when it is over."""
    if not config.shared_state():
        with state.common() as con:
            con.execute("SELECT 1")
        return True
    import psycopg

    from chess_coach import postgres

    try:
        where = postgres.settings() | {"connect_timeout": CONNECT}
        # `closing`, because a connection that is left by itself asks the database once more
        with contextlib.closing(psycopg.connect(**where)) as con, selectors.DefaultSelector() as heard:
            heard.register(con, selectors.EVENT_READ)
            con.pgconn.send_query(b"SELECT 1")
            until = time.monotonic() + ANSWER
            while con.pgconn.is_busy():
                if not heard.select(max(0.0, until - time.monotonic())):
                    raise postgres.UnavailableError("no answer")
                con.pgconn.consume_input()
            if con.pgconn.get_result().status != psycopg.pq.ExecStatus.TUPLES_OK:
                raise postgres.UnavailableError("an error for an answer")
    except postgres.UnavailableError as err:
        log.warning("the state database did not answer: %s", type(err).__name__)
        return False
    return True
