"""Signs of life, for whoever watches the hosted copy from outside (docs/operations.md, "Get a message when something
stops").

- `tell` calls an address that sends its owner a message when it has not been called for a while. The worker does that
  while it works, and the backup when it is made.
- `database_answers` is behind `GET /api/health?database=true`, which anybody may ask. So the database is asked once in
  a while, however many ask for it.
"""

import logging
import os
import threading
import time
from concurrent.futures import Future

import httpx

from chess_coach import config, state

log = logging.getLogger("chess_coach.alive")

WORKER = "CHESS_COACH_WORKER_ALIVE_URL"
BACKUP = "CHESS_COACH_BACKUP_ALIVE_URL"
KEEP = 10.0  # seconds that an answer about the database holds
LONGEST = 18.0  # seconds that a question may take. A free connection has 15, and then the log says what went wrong

_unheard: set[str] = set()  # the settings whose address did not answer the last time
_asking = threading.Lock()
_said: tuple[float, bool] | None = None  # when the database was asked, and whether it answered
_question: Future[bool] | None = None  # the last one, which a database that froze may still have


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
    """A question on a connection whose database has frozen waits for as long as that lasts: psycopg has no limit for
    it. So it waits in a thread of its own. Until it has ended there is no other one, because each keeps one of the few
    connections that everybody needs."""
    global _question
    if _question is not None and not _question.done():
        return False
    _question = Future()
    threading.Thread(target=_answer, args=(_question,), name="asking the database", daemon=True).start()
    try:
        return _question.result(LONGEST)
    except TimeoutError:
        log.warning("the state database did not answer in %d seconds", LONGEST)
        return False


def _answer(question: Future[bool]) -> None:
    try:
        question.set_result(_ask())
    except Exception as err:
        question.set_exception(err)


def _ask() -> bool:
    if not config.shared_state():
        with state.common() as con:
            con.execute("SELECT 1")
        return True
    from chess_coach import postgres

    try:
        with postgres.inside(postgres.SCHEMA_NAME) as con:
            con.execute("SELECT 1")
    except postgres.UnavailableError as err:
        log.warning("the state database did not answer: %s", type(err).__name__)
        return False
    return True
