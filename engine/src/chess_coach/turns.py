"""Which conversation is being answered, kept in the shared database.

On this computer one process answers everything and knows this itself. On the hosted copy the next request may reach
another copy of the program, so a conversation is claimed here before it is answered, and a request to stop is left
here for the copy that is answering to find.
"""

import time

from chess_coach import state
from chess_coach.config import shared_state

BEAT_SECONDS = 2.0  # how often an answering request says it is alive and looks for a request to stop
STALE_SECONDS = 20.0  # after this long without one, its copy is gone


def claim(session_id: str, token: str) -> str:
    """'mine' when the conversation is free, 'stopping' when its last answer is winding down, or 'taken'. An answer
    nobody is reading any more is told to stop, because its reader is back with something else."""
    if not shared_state():
        return "mine"
    now = time.time()
    with state.connect() as con:
        cur = con.execute(
            "INSERT INTO chat_turns (session_id, token, beat_at, stop) VALUES (?, ?, ?, 0) ON CONFLICT(session_id) "
            "DO UPDATE SET token = excluded.token, beat_at = excluded.beat_at, stop = 0, unread = 0 "
            "WHERE chat_turns.beat_at < ?",
            (session_id, token, now, now - STALE_SECONDS),
        )
        if cur.rowcount == 1:
            return "mine"
        con.execute("UPDATE chat_turns SET stop = 1 WHERE session_id = ? AND unread = 1", (session_id,))
        row = con.execute("SELECT stop FROM chat_turns WHERE session_id = ?", (session_id,)).fetchone()
    return "stopping" if row is None or row["stop"] else "taken"


def beat(session_id: str, token: str) -> bool:
    """Say the answer is still being written. Returns whether it has been asked to stop."""
    with state.connect() as con:
        con.execute(
            "UPDATE chat_turns SET beat_at = ? WHERE session_id = ? AND token = ?", (time.time(), session_id, token)
        )
        row = con.execute("SELECT token, stop FROM chat_turns WHERE session_id = ?", (session_id,)).fetchone()
    return row is None or row["token"] != token or bool(row["stop"])


def stop(session_id: str) -> None:
    if shared_state():
        with state.connect() as con:
            con.execute("UPDATE chat_turns SET stop = 1 WHERE session_id = ?", (session_id,))


def leave(session_id: str, token: str) -> None:
    """Nobody is reading this answer any more. It goes on, but it gives way to the next question."""
    if shared_state():
        with state.connect() as con:
            con.execute("UPDATE chat_turns SET unread = 1 WHERE session_id = ? AND token = ?", (session_id, token))


def running(session_id: str) -> bool:
    """Whether any copy of the program is answering in this conversation."""
    if not shared_state():
        return False
    with state.connect() as con:
        sql = "SELECT 1 FROM chat_turns WHERE session_id = ? AND beat_at >= ?"
        return con.execute(sql, (session_id, time.time() - STALE_SECONDS)).fetchone() is not None


def release(session_id: str, token: str) -> None:
    if shared_state():
        with state.connect() as con:
            con.execute("DELETE FROM chat_turns WHERE session_id = ? AND token = ?", (session_id, token))
