BEGIN TRANSACTION;
CREATE TABLE attempts (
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
INSERT INTO "attempts" VALUES(1,'set_01MAGQ6PFAGJYCB4E6C17CSK9N','mine:1:2:x','failed',0,2,0,900,'2026-12-23T05:50:21Z');
INSERT INTO "attempts" VALUES(2,'set_01MAGQ6PFAGJYCB4E6C17CSK9N','mine:1:2:x','solved',1,0,0,900,'2026-12-23T05:50:21Z');
INSERT INTO "attempts" VALUES(3,'set_01MAGQ6PFAGJYCB4E6C17CSK9N','lichess:a','solved',1,0,1,900,'2026-12-23T05:50:21Z');
CREATE TABLE board_events (
    id          TEXT PRIMARY KEY,         -- the BoardEvent id the app sends back while the board shows it
    session_id  TEXT,                     -- chat session whose coach made it
    kind        TEXT NOT NULL,            -- position | line | find_move
    event_json  TEXT NOT NULL,            -- the BoardEvent as sent, including a find_move's answers
    created_at  TEXT NOT NULL
);
INSERT INTO "board_events" VALUES('b1','s1','line','{"id": "b1", "kind": "line"}','2026-12-23T05:50:21Z');
CREATE TABLE chat_messages (  -- conversations with an OpenRouter model; Claude keeps its own
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id    TEXT NOT NULL,
    message_json  TEXT NOT NULL             -- one message, as it is sent to the model
);
INSERT INTO "chat_messages" VALUES(1,'s1','{"role": "user", "content": "What about 50%?"}');
INSERT INTO "chat_messages" VALUES(2,'s1','{"role": "assistant"}');
CREATE TABLE chat_sessions (
    session_id      TEXT PRIMARY KEY,     -- the id the app sees
    sdk_session_id  TEXT,                 -- the Claude Agent SDK session to resume
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
INSERT INTO "chat_sessions" VALUES('s1','sdk','2026-12-23T05:50:21Z','2026-12-23T05:50:21Z');
CREATE TABLE coach_memory (
    id          TEXT PRIMARY KEY,
    kind        TEXT NOT NULL CHECK (kind IN ('goal', 'session', 'check', 'preference')),
    text        TEXT NOT NULL,
    evidence    TEXT,                     -- the numbers or games behind it, as the coach wrote them
    status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dropped')),
    outcome     TEXT,                     -- what came of it, written when it is closed
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
INSERT INTO "coach_memory" VALUES('mem_01MAGQ6Q4G0DFJA083RVXWKX54','goal','Check captures',NULL,'done','Did it','2026-12-23T05:50:21Z','2026-12-23T05:50:21Z');
CREATE TABLE jobs (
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
INSERT INTO "jobs" VALUES('job_01MAGQ6Q5MWVBBNGBFTQVV497J','game','{"game_id": "1"}','running','Waiting to start',2,0,'{"a": 1}',NULL,NULL,'2026-12-23T05:50:21Z','2026-12-23T05:50:21Z');
CREATE TABLE lesson_drills (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id   TEXT NOT NULL REFERENCES lessons(id),
    line_id     TEXT NOT NULL,
    mistakes    INTEGER NOT NULL,
    completed   INTEGER NOT NULL,
    created_at  TEXT NOT NULL
);
INSERT INTO "lesson_drills" VALUES(1,'les_1','l1',1,1,'2026-12-23T05:50:21Z');
CREATE TABLE lessons (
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
INSERT INTO "lessons" VALUES('les_1','T','Italian Game','C50','white','i','[{"id": "l1", "name": "n", "moves": []}, {"id": "l2", "name": "m", "moves": []}]','[]',NULL,NULL,'2026-12-23T05:50:21Z');
CREATE TABLE model_spend (    -- what each paid model call cost, for the daily ceiling
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    usd         REAL NOT NULL,
    created_at  TEXT NOT NULL
);
INSERT INTO "model_spend" VALUES(1,0.02,'2026-12-23T05:50:22Z');
CREATE TABLE puzzle_mistakes (  -- wrong moves in a puzzle played in text, until it is finished
    set_id      TEXT NOT NULL,
    puzzle_id   TEXT NOT NULL,
    mistakes    INTEGER NOT NULL,
    PRIMARY KEY (set_id, puzzle_id)
);
INSERT INTO "puzzle_mistakes" VALUES('set_01MAGQ6PFAGJYCB4E6C17CSK9N','lichess:a',3);
CREATE TABLE puzzle_set_items (
    set_id      TEXT NOT NULL REFERENCES puzzle_sets(id),
    position    INTEGER NOT NULL,         -- 0-based play order
    puzzle_id   TEXT NOT NULL,
    puzzle_json TEXT NOT NULL,            -- the Puzzle as served when the set was created
    PRIMARY KEY (set_id, position)
);
INSERT INTO "puzzle_set_items" VALUES('set_01MAGQ6PFAGJYCB4E6C17CSK9N',0,'mine:1:2:x','{"id": "mine:1:2:x", "fen": "8/8/8/8/8/8/8/8 w - - 0 1", "orientation": "white"}');
INSERT INTO "puzzle_set_items" VALUES('set_01MAGQ6PFAGJYCB4E6C17CSK9N',1,'lichess:a','{"id": "lichess:a"}');
CREATE TABLE puzzle_sets (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    rationale   TEXT NOT NULL,
    created_at  TEXT NOT NULL,            -- ISO 8601 UTC
    session_id  TEXT                      -- chat session that created it, if any
);
INSERT INTO "puzzle_sets" VALUES('set_01MAGQ6PFAGJYCB4E6C17CSK9N','100% forks?','Why ','2026-12-23T05:50:21Z',NULL);
CREATE TABLE simulations (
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
INSERT INTO "simulations" VALUES('sim_01MAGQ6Q6ZY5YS5GGJ1P955VGV','1',4,'fen','white',3,'["e2e4"]',NULL,'2026-12-23T05:50:21Z','2026-12-23T05:50:21Z');
CREATE INDEX attempts_puzzle ON attempts(puzzle_id);
CREATE INDEX attempts_set ON attempts(set_id);
CREATE INDEX chat_messages_session ON chat_messages(session_id, id);
CREATE INDEX lesson_drills_lesson ON lesson_drills(lesson_id);
DELETE FROM "sqlite_sequence";
INSERT INTO "sqlite_sequence" VALUES('attempts',3);
INSERT INTO "sqlite_sequence" VALUES('chat_messages',2);
INSERT INTO "sqlite_sequence" VALUES('lesson_drills',1);
INSERT INTO "sqlite_sequence" VALUES('model_spend',1);
COMMIT;
