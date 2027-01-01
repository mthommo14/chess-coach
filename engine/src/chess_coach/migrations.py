"""The tables of the app state, as numbered steps. A database takes the ones it has not had, in order, and writes them
down in its table `migrations`. A step is taken whole or not at all. `state.py` does that for state.sqlite when it opens
the file, each step in a transaction of its own, and `postgres.py` for a schema in Postgres, where each player can have
one, with all that are missing in one transaction.

To change the tables, add a step. Never edit one that has gone out: the databases that had it will not have it again.

- The SQL runs in both databases. `postgres.from_sqlite` translates the types, and no more.
- While a new version goes live the one before it still runs on the same tables, and it may have to come back. So a
  new column can be empty or has a default, and nothing is renamed or dropped while a version that uses it is live.
"""

import re
import sqlite3
from collections.abc import Iterator
from dataclasses import dataclass


@dataclass(frozen=True)
class Migration:
    number: int
    name: str
    everywhere: str
    hosted: str = ""  # only in Postgres, because each request may reach another copy of the program
    hosted_once: str = ""  # only in Postgres and only in the usual player's schema: what belongs to no player


TABLE = """
CREATE TABLE IF NOT EXISTS migrations (
    number      INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    applied_at  TEXT NOT NULL             -- ISO 8601 UTC
);
"""
DONE = "INSERT INTO migrations (number, name, applied_at) VALUES (?, ?, ?)"


def statements(sql: str) -> Iterator[str]:
    """One at a time, because sqlite3 ends the transaction before it runs a script of several."""
    one = ""
    *pieces, rest = re.sub(r"--.*", "", sql).split(";")
    for piece in pieces:
        one += piece + ";"
        if sqlite3.complete_statement(one):
            yield one
            one = ""
    if (one + rest).strip():
        raise ValueError("A step has to end with a semicolon.")


MIGRATIONS = (
    # A state from before there were steps has these tables already, exactly so. IF NOT EXISTS leaves them as they are.
    Migration(
        1,
        "the tables there were on 23 December 2026",
        """
CREATE TABLE IF NOT EXISTS puzzle_sets (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    rationale   TEXT NOT NULL,
    created_at  TEXT NOT NULL,            -- ISO 8601 UTC
    session_id  TEXT                      -- chat session that created it, if any
);
CREATE TABLE IF NOT EXISTS puzzle_set_items (
    set_id      TEXT NOT NULL REFERENCES puzzle_sets(id),
    position    INTEGER NOT NULL,         -- 0-based play order
    puzzle_id   TEXT NOT NULL,
    puzzle_json TEXT NOT NULL,            -- the Puzzle as served when the set was created
    PRIMARY KEY (set_id, position)
);
CREATE TABLE IF NOT EXISTS attempts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    set_id      TEXT,
    puzzle_id   TEXT NOT NULL,
    result      TEXT NOT NULL CHECK (result IN ('solved', 'failed', 'skipped')),
    first_try   INTEGER NOT NULL,         -- 1 when solved with no wrong move, hint or reveal
    mistakes    INTEGER NOT NULL,
    hints       INTEGER NOT NULL,
    ms          INTEGER NOT NULL,
    created_at  TEXT NOT NULL             -- ISO 8601 UTC
);
CREATE INDEX IF NOT EXISTS attempts_puzzle ON attempts(puzzle_id);
CREATE INDEX IF NOT EXISTS attempts_set ON attempts(set_id);
CREATE TABLE IF NOT EXISTS chat_sessions (
    session_id      TEXT PRIMARY KEY,     -- the id the app sees
    sdk_session_id  TEXT,                 -- the Claude Agent SDK session to resume
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_messages (  -- conversations with an OpenRouter model; Claude keeps its own
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id    TEXT NOT NULL,
    message_json  TEXT NOT NULL             -- one message, as it is sent to the model
);
CREATE INDEX IF NOT EXISTS chat_messages_session ON chat_messages(session_id, id);
CREATE TABLE IF NOT EXISTS model_spend (    -- what each paid model call cost, for the daily ceiling
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    usd         REAL NOT NULL,
    created_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS board_events (
    id          TEXT PRIMARY KEY,         -- the BoardEvent id the app sends back while the board shows it
    session_id  TEXT,                     -- chat session whose coach made it
    kind        TEXT NOT NULL,            -- position | line | find_move
    event_json  TEXT NOT NULL,            -- the BoardEvent as sent, including a find_move's answers
    created_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lessons (
    id            TEXT PRIMARY KEY,
    title         TEXT NOT NULL,
    opening_name  TEXT NOT NULL,          -- as the chess-openings dataset names it
    eco           TEXT NOT NULL,
    side          TEXT NOT NULL CHECK (side IN ('white', 'black')),
    intro         TEXT NOT NULL,
    lines_json    TEXT NOT NULL,          -- [LessonLine] without drills and last_mistakes (from lesson_drills)
    links_json    TEXT NOT NULL,
    puzzle_set_id TEXT,
    session_id    TEXT,                   -- chat session whose coach made it
    created_at    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lesson_drills (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id   TEXT NOT NULL REFERENCES lessons(id),
    line_id     TEXT NOT NULL,
    mistakes    INTEGER NOT NULL,
    completed   INTEGER NOT NULL,
    created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS lesson_drills_lesson ON lesson_drills(lesson_id);
CREATE TABLE IF NOT EXISTS coach_memory (
    id          TEXT PRIMARY KEY,
    kind        TEXT NOT NULL CHECK (kind IN ('goal', 'session', 'check', 'preference')),
    text        TEXT NOT NULL,
    evidence    TEXT,                     -- the numbers or games behind it, as the coach wrote them
    status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dropped')),
    outcome     TEXT,                     -- what came of it, written when it is closed
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
    id          TEXT PRIMARY KEY,
    kind        TEXT NOT NULL,            -- refresh | game
    args_json   TEXT NOT NULL,
    status      TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
    step        TEXT NOT NULL,            -- one plain line on what it is doing
    done        INTEGER NOT NULL DEFAULT 0,
    total       INTEGER NOT NULL DEFAULT 0,
    result_json TEXT,
    error       TEXT,
    pid         INTEGER,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS puzzle_mistakes (  -- wrong moves in a puzzle played in text, until it is finished
    set_id      TEXT NOT NULL,
    puzzle_id   TEXT NOT NULL,
    mistakes    INTEGER NOT NULL,
    PRIMARY KEY (set_id, puzzle_id)
);
CREATE TABLE IF NOT EXISTS simulations (
    id          TEXT PRIMARY KEY,
    game_id     TEXT,                     -- the game the position came from, if any
    ply         INTEGER,                  -- the position is the one before this ply of that game
    start_fen   TEXT NOT NULL,
    color       TEXT NOT NULL CHECK (color IN ('white', 'black')),
    level       INTEGER NOT NULL,
    moves_json  TEXT NOT NULL,            -- UCI moves played from start_fen
    result      TEXT,                     -- 1-0, 0-1, 1/2-1/2, or null while it goes on
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
""",
        hosted="""
CREATE TABLE IF NOT EXISTS chat_turns (
    session_id  TEXT PRIMARY KEY,         -- the conversation being answered
    token       TEXT NOT NULL,            -- the request that answers it
    beat_at     REAL NOT NULL,            -- when that request last said it was alive, in seconds since 1970
    stop        INTEGER NOT NULL          -- 1 when it has been asked to stop
);
""",
        hosted_once="""
CREATE TABLE IF NOT EXISTS sign_ins (
    token_hash  TEXT PRIMARY KEY,         -- SHA-256 of the cookie, so the table alone lets no one in
    email_hash  TEXT NOT NULL,            -- the address it was given to
    created_at  REAL NOT NULL,
    expires_at  REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS sign_in_tries (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    what        TEXT NOT NULL,            -- 'code' asked for one, 'check' entered one
    who         TEXT NOT NULL,            -- a hash: of a network, or of the address codes are sent to
    at          REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS sign_in_tries_who ON sign_in_tries(what, who, at);
""",
    ),
    # Chosen by whoever sends the result, so one that is sent again is kept once. Older rows have none.
    Migration(
        2,
        "an id on every result",
        """
ALTER TABLE attempts ADD COLUMN write_id TEXT;
CREATE UNIQUE INDEX attempts_write ON attempts(write_id);
ALTER TABLE lesson_drills ADD COLUMN write_id TEXT;
CREATE UNIQUE INDEX lesson_drills_write ON lesson_drills(write_id);
""",
    ),
    Migration(
        3,
        "conversations that can be read back",
        """
CREATE TABLE chat_history (               -- what was asked and what the app was sent for it, one row for each turn
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id   TEXT NOT NULL,
    message      TEXT NOT NULL,
    board_json   TEXT,                    -- the board that was sent with it
    status       TEXT NOT NULL,           -- running, then done, stopped or failed
    events_json  TEXT NOT NULL,           -- the answer as the stream's events, once it has ended
    created_at   TEXT NOT NULL
);
CREATE INDEX chat_history_session ON chat_history(session_id, id);
""",
        hosted="""
ALTER TABLE chat_turns ADD COLUMN unread INTEGER NOT NULL DEFAULT 0;  -- 1 when nobody is reading the answer any more
""",
    ),
    Migration(
        4,
        "links that let guests in",
        "",
        hosted_once="""
CREATE TABLE invites (
    id           TEXT PRIMARY KEY,
    secret_hash  TEXT NOT NULL UNIQUE,    -- SHA-256 of what the link carries, so the table alone lets no one in
    created_at   REAL NOT NULL,
    expires_at   REAL NOT NULL,
    used_by      TEXT,                    -- the address it was first opened with, which it then belongs to
    revoked_at   REAL
);
CREATE TABLE guest_sign_ins (
    token_hash  TEXT PRIMARY KEY,         -- SHA-256 of the cookie
    invite_id   TEXT NOT NULL REFERENCES invites(id),
    created_at  REAL NOT NULL,
    expires_at  REAL NOT NULL
);
""",
    ),
    Migration(
        5,
        "which player a model call was for",
        """
CREATE TABLE model_spend_by (             -- unless it was the usual one
    spend_id  INTEGER PRIMARY KEY,        -- the id in model_spend
    player    TEXT NOT NULL
);
""",
    ),
    Migration(
        6,
        "what the player has set for themselves",
        """
CREATE TABLE player_settings (
    key         TEXT PRIMARY KEY,         -- level: how well they say they play
    value       TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
""",
    ),
    Migration(
        7,
        "lessons on the board",
        """
CREATE TABLE walks (
    id          TEXT PRIMARY KEY,
    session_id  TEXT,                     -- the conversation it belongs to
    plan_json   TEXT NOT NULL,            -- its parts and their moves (coach/plan.py)
    place_json  TEXT NOT NULL,            -- where the player is (coach/walks.py)
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
""",
    ),
    Migration(
        8,
        "conversations with a name and a colour, that can be deleted",
        """
ALTER TABLE chat_sessions ADD COLUMN name TEXT;        -- what the player called it
ALTER TABLE chat_sessions ADD COLUMN color TEXT;       -- one of the app's names for the colours of threads
ALTER TABLE chat_sessions ADD COLUMN deleted_at TEXT;  -- it can be brought back for a while (chats.py)
""",
    ),
    Migration(
        9,
        "puzzle sets without an end",
        """
ALTER TABLE puzzle_sets ADD COLUMN goes_on TEXT;       -- JSON: what its next puzzles should be like (practice.py)
""",
    ),
    Migration(
        10,
        "the plan the player and the coach made",
        """
CREATE TABLE plans (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    days_json   TEXT NOT NULL,            -- what each day is for, and when the first one is (training_plan.py)
    created_at  TEXT NOT NULL,
    ended_at    TEXT                      -- when another one took its place
);
""",
    ),
    Migration(
        11,
        "how the coach came to each answer",
        """
CREATE TABLE turn_traces (
    id          INTEGER PRIMARY KEY,      -- the turn's id in chat_history, which has the question and the answer
    session_id  TEXT NOT NULL,
    seconds     REAL NOT NULL,            -- from the question to the last word
    usd         REAL NOT NULL,
    steps_json  TEXT NOT NULL             -- everything that happened in between (coach/trace.py)
);
CREATE INDEX turn_traces_session ON turn_traces(session_id, id);
""",
    ),
    Migration(
        12,
        "what the player said about an answer",
        """
ALTER TABLE chat_history ADD COLUMN verdict TEXT;      -- helped, wrong or missed: not what was asked
ALTER TABLE chat_history ADD COLUMN remark TEXT;       -- one line of the player's own words about it
ALTER TABLE chat_history ADD COLUMN heard_at TEXT;
""",
    ),
    Migration(
        13,
        "the threads of the web app, for every device of the player",
        """
CREATE TABLE threads (
    id           TEXT PRIMARY KEY,        -- the app's own name for it
    rev          INTEGER NOT NULL UNIQUE, -- the number of its last change: every change of any thread has the next one
    thread_json  TEXT,                    -- as the app wrote it, or null once it is deleted
    changed_at   REAL NOT NULL            -- when the player changed it, in seconds since 1970
);
""",
    ),
    Migration(
        14,
        "puzzles that ended with a good move which is not the answer",
        # Its `result` is 'skipped', so that a program from before this step passes over it as neither right nor wrong.
        """
ALTER TABLE attempts ADD COLUMN good INTEGER NOT NULL DEFAULT 0;  -- 1 when a good move that is not the answer ended it
""",
    ),
    # `sign_ins`, `invites` and `guest_sign_ins` stay for the version before this one, and nothing reads them any more.
    Migration(
        15,
        "an account for everyone",
        "",
        hosted_once="""
CREATE TABLE accounts (
    id             TEXT PRIMARY KEY,
    email          TEXT NOT NULL UNIQUE,  -- in small letters, and proven with a code
    created_at     REAL NOT NULL,
    signed_in_at   REAL NOT NULL,         -- the last time a code was entered
    seen_at        REAL NOT NULL,         -- the last visit, give or take an hour
    link_asked_at  REAL,                  -- when they answered whether to link an account on Chess.com or Lichess
    stopped_at     REAL,                  -- the owner has shut it out
    deleted_at     REAL                   -- being deleted: nobody gets in, and what is left of it goes
);
CREATE TABLE account_sessions (
    token_hash  TEXT PRIMARY KEY,         -- SHA-256 of the cookie, so the table alone lets no one in
    account_id  TEXT NOT NULL REFERENCES accounts(id),
    created_at  REAL NOT NULL,
    expires_at  REAL NOT NULL             -- 30 days after the code
);
CREATE INDEX account_sessions_account ON account_sessions(account_id);
CREATE TABLE account_players (
    id          TEXT PRIMARY KEY,         -- names their schema and their folder, and is never used twice
    account_id  TEXT NOT NULL REFERENCES accounts(id),
    site        TEXT,                     -- chess.com or lichess, or null without an account there
    username    TEXT NOT NULL,            -- in small letters, or empty
    name        TEXT,
    since       TEXT,                     -- the day their games are brought in from, YYYY-MM-DD in their time zone
    time_zone   TEXT NOT NULL,
    time_class  TEXT NOT NULL,
    created_at  REAL NOT NULL,
    unlinked_at REAL                      -- their account there was unlinked, and its files still have to go
);
CREATE INDEX account_players_account ON account_players(account_id);
CREATE TABLE account_links (              -- every time a name on Chess.com or Lichess was linked, for the limit on it
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id  TEXT NOT NULL REFERENCES accounts(id),
    linked_at   REAL NOT NULL
);
CREATE INDEX account_links_account ON account_links(account_id, linked_at);
CREATE TABLE sign_in_codes (              -- one for each browser that asked for one
    ask_hash    TEXT PRIMARY KEY,         -- SHA-256 of what that browser was given
    email       TEXT NOT NULL,
    code_hash   TEXT NOT NULL,            -- HMAC with a key that is not in the database
    created_at  REAL NOT NULL,
    expires_at  REAL NOT NULL,            -- 15 minutes later
    tries       INTEGER NOT NULL DEFAULT 0,
    used_at     REAL
);
CREATE INDEX sign_in_codes_email ON sign_in_codes(email, created_at);
""",
    ),
    Migration(
        16,
        "work for the computer that analyses games",
        "",
        hosted_once="""
CREATE TABLE work (                       -- one row for a job, from its first part to its last
    id           TEXT PRIMARY KEY,
    player_id    TEXT NOT NULL,           -- one of account_players, or for a `remove` one who was there
    kind         TEXT NOT NULL,           -- first | refresh | game | remove
    part         INTEGER NOT NULL DEFAULT 0,  -- of a `first` or a `refresh`: the part that is next
    args_json    TEXT NOT NULL,
    priority     INTEGER NOT NULL,        -- the smallest goes first
    status       TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
    step         TEXT NOT NULL,           -- one plain line on what it is doing
    done         INTEGER NOT NULL DEFAULT 0,
    total        INTEGER NOT NULL DEFAULT 0,
    result_json  TEXT,
    error        TEXT,
    attempts     INTEGER NOT NULL DEFAULT 0,  -- at this part
    not_before   REAL NOT NULL,           -- a part that failed waits a while
    worker       TEXT,
    token        TEXT,                    -- of the try that is going on: an older one may not write any more
    lease_until  REAL,                    -- it is taken for dead when it has not renewed this
    created_at   REAL NOT NULL,
    updated_at   REAL NOT NULL
);
CREATE UNIQUE INDEX work_once ON work(player_id, kind, args_json) WHERE status IN ('queued', 'running');
CREATE UNIQUE INDEX work_alone ON work(player_id) WHERE status = 'running';
CREATE INDEX work_next ON work(status, priority, created_at);
CREATE INDEX work_player ON work(player_id, created_at);
CREATE TABLE shelves (                    -- which version of a player's games the site has to show
    player_id     TEXT PRIMARY KEY,
    version       TEXT NOT NULL,          -- as the shelf's manifest has it
    published_at  REAL NOT NULL
);
CREATE TABLE workers (
    name     TEXT PRIMARY KEY,
    seen_at  REAL NOT NULL,
    build    TEXT                         -- the version of the program it runs
);
""",
    ),
    Migration(
        17,
        "what each account has used of what everyone shares",
        """
ALTER TABLE model_spend_by ADD COLUMN account_id TEXT;  -- whose it was, or null for the owner's players
""",
        hosted_once="""
CREATE TABLE engine_use (                 -- how long Stockfish has searched on the server
    day         TEXT NOT NULL,            -- YYYY-MM-DD in UTC
    account_id  TEXT NOT NULL,            -- or empty for the owner
    seconds     REAL NOT NULL,
    PRIMARY KEY (day, account_id)
);
CREATE INDEX model_spend_day ON model_spend(created_at);
""",
    ),
    Migration(
        18,
        "errors that can be read later",
        """
CREATE TABLE errors (                     -- of everybody, in the usual player's state (errors.py)
    code        TEXT PRIMARY KEY,         -- what the player was shown
    side        TEXT NOT NULL,            -- browser | server
    place       TEXT NOT NULL,            -- the page, or what the server was asked for
    build       TEXT NOT NULL,            -- the version of ChessBrain
    account_id  TEXT NOT NULL,            -- or empty when nobody was signed in
    what        TEXT NOT NULL,            -- the kind of the error and where in the code it was, without its words
    times       INTEGER NOT NULL DEFAULT 1,
    at          REAL NOT NULL             -- the last time
);
CREATE INDEX errors_at ON errors(at);
""",
    ),
)
