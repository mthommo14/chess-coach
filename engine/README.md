# Chess Coach backend

The Python backend for Chess Coach.
It downloads the player's games from Chess.com or Lichess, analyses them with Stockfish, turns their errors into error events, clusters and puzzles, imports the Lichess puzzle library, and serves all of it, plus a Claude coach, through the HTTP API in `docs/api.md`.

Stockfish is the source of truth for every chess fact.
Claude chooses, groups and explains, and never invents a position or a move.

## Setup

Needs Python 3.13, uv and Node.js (for the engine).

```
cd engine
uv sync          # Python environment
npm ci           # installs the Stockfish engine from package-lock.json
```

## Data directory

Every file the backend reads or writes lives in one data directory: `engine/data/` by default (gitignored).
Set `CHESS_COACH_DATA_DIR` to put it somewhere else, for example on a server.
No code assumes any other location.

```
<data>/
  raw/<username>/      Chess.com JSON: games/YYYY-MM.json, profile.json, stats.json
  parquet/             the pipeline's tables, one parquet file each (the source of truth for coach.duckdb)
  coach.duckdb         analytics database, rebuilt by the pipeline from parquet/
  state.sqlite         app state owned by the API: puzzle sets, attempts, chat sessions, board events
  lichess/             the Lichess puzzle download, library.duckdb, and brilliant.duckdb with the brilliant moves in it
  openings/            the Lichess opening book, as downloaded
  stockfish.sqlite     what Stockfish has found, so the same question is not searched twice; safe to delete
  depths.sqlite        every depth of the searches behind the labels of moves; nothing deletes it, and it takes hours to make again
  job_logs/            one log per background job
```

## Storage

There are four databases, split by who writes them and how often.

| File | Written by | Read by |
|---|---|---|
| `coach.duckdb` | every pipeline step, and the labelling of moves, as a whole new file swapped in atomically | the API, read-only, one short connection per request |
| `state.sqlite` | the API, its background jobs and the MCP server | the same three; the coach's SQL tool gets a copy without the conversations |
| `lichess/library.duckdb` | `chess-coach library`, once | the API, read-only |
| `shelf/shelf.sqlite` | `chess-coach shelf build`, all of it anew | the coach's search (see "The shelf") |

The hosted copy keeps the state in Postgres, fetches `coach.duckdb` and its part of the library, and can have the shelf in Postgres too (see "The hosted copy" and "The shelf").

Rebuilding `coach.duckdb` never touches `state.sqlite`, so puzzle sets, attempts, chat sessions and board events survive any pipeline run.
A rebuild writes a complete new database next to the old one and renames it into place, so a reader sees the old or the new database, never a half-built one.
On Windows an open file cannot be replaced: the rebuild retries for 15 seconds and then stops with a clear message, leaving the old database intact, and the command can be run again.
The API only holds the file for the length of one request, so in practice the swap succeeds while the API is running.
A `coach.duckdb` that is damaged, or that a newer DuckDB made, is made again from `parquet/` by the next pipeline step or job (`db.bring_up`).
One that another program has open for writing is not taken for damaged: the step stops and leaves the file as it is.

Every accuracy in `coach.duckdb` goes by today's rule, also in tables that an older version of the program made.
Whoever reads them or adds a game to them first has all of them worked out again from `moves` (`classify.rescore`), which takes a second or two and asks Stockfish nothing.
The hosted copy does the same with a file it has fetched, and a file of a game between AIs is left as it is and worked out whenever it is read (`aigame.read`).
While a job has the tables, a reader waits up to 20 seconds for it and then shows the older numbers, until the next step or job puts them right.
Reports whose moves are not there, or do not have every column that the rule reads, stay as they are.
A change to the rule needs a higher `game_accuracy.ACCURACY_RULE` and nothing else.

The coach's SQL tool (`query_data`) runs in a sandbox: `coach.duckdb` and the library opened read-only, a copy of the state without the conversations, the spending and the web app's threads, then all file system access disabled (`enable_external_access = false`) and the configuration locked, so a query cannot read or write any other file, attach anything or install anything.
One answer is at most 200 rows and about 40,000 characters, and a value over 2,000 characters is cut short and says so.
On top of that, only a single `SELECT` statement is accepted, results are capped by a row limit and a watchdog interrupts queries that run too long.

### coach.duckdb tables

- `games`: one row per Chess.com game (all time classes).
  Key columns: `game_id`, `url`, `end_time` (UTC), `time_class`, `rules`, `my_color` (`w`/`b`), `my_rating`, `opp_username`, `opp_rating`, `outcome` (`W`/`D`/`L`), `eco`, `opening`, `pgn`.
- `moves`: one row per engine-analysed move (both players).
  Key columns: `game_id`, `ply`, `move_no`, `mine`, `san`, `uci`, `fen_before`, `best_uci`, `best_san`, `best_line` (SAN, up to 8 plies), `eval_before_cp` and `eval_after_cp` (White's view), `mover_win_before`, `mover_win_after` (0-100), `loss` (expected points, 0-1), `cls` (the band of that loss, see "Conventions"), `accuracy`, `clock_s`, `spent_s`, `non_pawn`.
- `game_reports`: one row per analysed game, with its story and its accuracies.
  `accuracy_rule` says by which rule the accuracies were made (`game_accuracy.ACCURACY_RULE`), and is empty in a row from before there was a second rule.
- `events`, `clusters`, `cluster_features`, `puzzles`, `brilliants`: described with the steps that build them below.
- `move_labels`: one row per move of the games that have been labelled (see "Labels close to Chess.com's").
  - `game_id`, `ply`: the move, as in `moves`.
  - `label`: Great, Best, Excellent, Good, Inaccuracy, Mistake, Miss or Blunder.
    The review shows it in place of `cls` in `moves`.
  - `reason`: why, as half a sentence.
    Its win chances are those of the rules and not those of the app, so it is not to be shown to a player.
  - `sure`: how likely the label is beside every other one, from 0 to 1, with Best, Excellent and Good counted as one.
  - `other`: the label that came next, and empty for a checkmate and for the only legal move.
  - `rules`: the version of the rules (`move_labels.RULES`).
- `meta`: `built_at`.

### state.sqlite tables

`migrations.py` makes them, in numbered steps, and the table `migrations` says which steps this file has had.
To change a table, add a step; never edit one that has gone out.
The steps run when the file is first opened, so a new version needs no command, and they take over a state from before there were steps as it is.

- `puzzle_sets` (`id`, `title`, `rationale`, `created_at`, `session_id`).
- `puzzle_set_items` (`set_id`, `position`, `puzzle_id`, `puzzle_json`): each set keeps a snapshot of its puzzles, so a set still opens even if a later pipeline run drops a puzzle.
- `attempts` (`set_id`, `puzzle_id`, `result`, `first_try`, `mistakes`, `hints`, `ms`, `created_at`, `write_id`, `good`): `write_id` comes from the sender and is unique, so a result sent twice is kept once.
  `good` is 1 for a puzzle that a good move ended which is not the answer.
  Its `result` in the table is `skipped`, so that an older version passes over it, and `state.attempts()` says `good`.
- `chat_sessions` (`session_id`, `sdk_session_id`, `created_at`, `updated_at`).
- `chat_history` (`session_id`, `message`, `board_json`, `status`, `events_json`, `created_at`, `verdict`, `remark`, `heard_at`): every turn as the app was told it, so a chat can be read back after the app was closed.
  The last three are what the player said about the answer: `helped`, `wrong` or `missed`, one line of their own, and when.
  An OpenRouter model's own memory of the conversation is in `chat_messages`, and holds only turns that ended well.
- `lessons` and `lesson_drills`: the opening lessons and how each line was drilled, with a `write_id` like that of `attempts`.
- `coach_memory`: goals, sessions and things to check next time.
- `jobs`: background work and how far it has got.
- `simulations`: practice games against Stockfish.
- `threads` (`id`, `rev`, `thread_json`, `changed_at`): the threads of the web app with their boards, as the app wrote them, so that every device has them.
  `rev` counts the changes of all threads together, and a deleted thread keeps its row without a text (`threads_api.py`).
- `board_events` (`id`, `session_id`, `kind`, `event_json`, `created_at`): every `BoardEvent` the coach put on the board, including a find-the-move's answers, so the backend grades his answer itself.

## Commands

All commands run from `engine/` as `uv run chess-coach <command>`.

| Command | What it does |
|---|---|
| `collect [--all]` | Downloads the player's games from Chess.com or Lichess into `<data>/raw/<username>/`, or `<data>/raw/` itself where that already holds this player's games. Older months of Chess.com are cached; the newest two are always refetched because it files games by US date. A player who was added in the app has their games from the day they chose, which is three months back unless they say another, and the newest 5,000 at the most. Anybody else starts with their newest 200 or so. `--all` refetches every month. |
| `analyse [--days N \| --since YYYY-MM-DD] [--time-class rapid] [--depth 18] [--workers N] [--endings]` | Rebuilds `games.parquet` from `raw/`, then engine-analyses every selected game not yet in `moves.parquet` (rules `chess` only). `--since` is a day in the player's time zone. Progress is saved every 10 games. `--endings` analyses no new game and looks deeper at the endings of the analysed ones (see "Choosing what to search deeply"). |
| `kpis [--since YYYY-MM-DD] [--time-class KIND]` | Prints the KPI report: the benchmark against the games since, or the last 20 games against the ones before for a player who has no benchmark. Without `--time-class` it is about the kind of game the player's numbers are about. |
| `events` | Finds the error events in the analysed games, computes their features and tactical themes, writes `events.parquet` and rebuilds `coach.duckdb`. Prints counts and feature shares. |
| `openings [--force]` | Downloads the Lichess opening book into `<data>/openings/` (skipped for the files that are present, unless `--force`) and indexes the opening moves of every game. |
| `classify` | Names the kind of each mistake and the story of each game by fixed rules (see "Naming mistakes and games"). |
| `cluster` | Groups the error events into clusters (model and number of clusters chosen by measurement), writes `cluster_id` onto every event, the `clusters`, `cluster_features` and `cluster_selection` tables, and rebuilds `coach.duckdb`. Prints the selection table and the clusters. |
| `puzzles [--workers N]` | Turns error events into engine-verified puzzles (`puzzles` table). Engine results are cached in `parquet/puzzle_checks.parquet`, so re-runs only verify new candidates. Also finds the brilliant moves in the analysed games (`brilliants` table, see "Brilliant moves"). Prints counts by flavour, cluster and theme, rejections by reason, and the validator result. |
| `move-labels [--games N] [--workers N]` | Gives the moves of the analysed games labels close to Chess.com's, in the table `move_labels` (see "Labels close to Chess.com's"). The newest game comes first, each is kept when it is done, and Ctrl+C stops it. The next run goes on from there. |
| `library [--force]` | Downloads the Lichess puzzle library into `<data>/lichess/` (skipped when the file is present) and imports it into `lichess/library.duckdb` (skipped when that file's rows are already imported). Then lists the brilliant moves in it in `lichess/brilliant.duckdb`, which takes about ten minutes with three processes (skipped when that is done for this import and this version of the rule). |
| `label` | Asks Claude once per cluster for a `title` (six words or fewer), a two-sentence `summary` in the second person and one sentence of `advice`, from the cluster's statistics and five example events; keeps the deterministic fallback title when Claude is unavailable or the answer breaks those rules. |
| `refresh [--days N \| --since YYYY-MM-DD] [--time-class rapid] [--workers N]` | Runs `collect`, `analyse`, `openings`, `events`, `classify`, `cluster`, `puzzles` and `label` in order. With no game to analyse it still finishes, and says which games there were. |
| `warm [--minutes 30]` | Asks Stockfish beforehand what everyone asks for (see "What Stockfish has already found"). |
| `serve` | Serves the API, the coach and the built web app on `127.0.0.1:8000` (see below). |
| `mcp` | Serves the coach's tools to an MCP client over stdio (see "The MCP server"). |
| `knowledge [note-id]` | Checks the chess notes, or those whose id starts with `note-id`: their format, and what they claim about every position. With `--endings` it writes `endings.json` again. |
| `shelf fetch [source]`, `shelf cut [source]`, `shelf build` | Downloads the free chess books that `shelf/sources.json` names, one request at a time; cuts out the passages that `shelf/chosen.json` names, with their moves played through and looked at by Stockfish; and makes the search from them and the notes. The texts stay in `<data>/shelf/` and are never committed. |
| `heard [--days N]` | Writes `<data>/heard.html`, a private page of what players ask, by subject and level, and where the coach fails them: answers marked down, questions asked again, nothing found, long waits, and where they stopped. Each row opens the whole turn. It goes when a conversation is deleted for good. For what is asked on the hosted copy: `CHESS_COACH_STATE=postgres uv run --env-file ../.env chess-coach heard`. |
| `shelf push` | Puts the built shelf into the hosted copy's Postgres (see "The shelf"). |
| `traces [n] [--last N]` | Lists the coach's last 20 turns, or `--last N` of them, and with the number of one tells step by step how its answer came to be (`coach/trace.py`). |
| `ai-game [--white MODEL] [--black MODEL] [--effort medium] [--day YYYY-MM-DD]` | Lets two Claude models play each other and keeps the game in `ai-games/` in the repository (see "Games between AIs"). |
| `job <id>` | Runs one background job. The app and the MCP server start it; nobody types it. |
| `worker [--stop]` | Fetches and analyses the games of everyone with an account on the hosted copy, until it is stopped (see [docs/worker.md](../docs/worker.md)). Its data directory is `engine/data-site/`. |
| `publish [--no-library]` | Uploads the analysed games, the opening book and part of the puzzle library for the hosted copy (see "The hosted copy"). Only what changed is sent. |
| `accounts list` | Who has an account on the hosted copy, with their player, the size of what they saved, and what the coach cost and how long Stockfish searched for them in 30 days (see "The hosted copy"). Then when the worker was last heard of. |
| `accounts browsers <address>`, `accounts sign-out <address> [<id>]` | Lists where an account is signed in, or signs it out everywhere or in one browser, such as when a phone is lost. Your own account too. |
| `accounts stop <address>`, `accounts let-in <address>` | Shuts an account out and keeps everything of theirs, or lets it back in. |
| `accounts delete <address>` | Deletes an account with everything of theirs, for good, after asking. |
| `build-db` | Rebuilds `coach.duckdb` from the parquet files. Every pipeline step already does this at its end. |
| `reset-state [--yes] [--backup-dir DIR]` | Deletes everything in `state.sqlite` (puzzle sets, attempts, chats, board events, lessons, coach memory, jobs, practice games, settings, the web app's threads and what the paid models have cost, so the ceiling of the day starts again), after copying it to `<data>/backups/state-<UTC time>.sqlite`. It lists what it will delete and asks first unless `--yes` is given. The analysed games, clusters and puzzles are untouched. Safe while the API runs. |

## What Stockfish has already found

`src/chess_coach/cache.py` keeps every finished search from depth 12 up in `stockfish.sqlite`, for the coach, the lessons, the puzzles and the pipeline together.
A position that was searched when a game was analysed is then known at once when the coach is asked about it.

- Only the very same question is answered from it: the same Stockfish build and size of its memory, position, depth, number of lines and choice of moves.
  A deeper result never answers a shallower question, because the numbers before and after a move must come from the same depth.
- A search that its time limit cut short is not kept.
- Positions belong to nobody, so all players share the file, in `config.shared_dir()`.
- It holds at most 100 MB, and the searches unused for the longest go first.
- `uv run chess-coach warm` fills it beforehand with what everyone asks for: the positions that the main openings go through and those in the coach's notes.
  It stops after 30 minutes, or `--minutes`, and the next run carries on from there.
- The server and the command line turn it on.
  Tests and experiments do not, so there a search is a search.

`src/chess_coach/depths.py` keeps other searches, in `depths.sqlite`: those that the labels of moves are made from (next section).
The rules for those labels look at how the answer changes from depth 1 to 18, so `stockfish.Engine.every_depth` tells every depth, with the first eight moves of each line, where `analyse` tells the last one only.

- There are two searches of a position to depth 18: one line by the small Stockfish that everything else uses, and two lines by the full-size one, `stockfish-19-single` in the same npm package.
  Only the computer that analyses games needs the full-size one.
- Both begin with an empty memory and see the position alone, without the moves that led to it.
- Each search has a row, found by the name of the Stockfish with its settings, the position, the depth and the number of lines, so the answer of one Stockfish is never read for another's.
- A position takes about 620 bytes for both searches.
- Nothing is ever deleted from it, a damaged file is put aside, and it is never published.

## Labels close to Chess.com's

`src/chess_coach/move_labels.py` gives every move of a game a label close to the one that Chess.com gives it, with the reason in words and how sure it is.
It knows the six labels of the bands, and Miss and Great.
A review shows these labels, with their sentences from `commentary.py`, and the coach says them too.
A game that has none yet shows the bands of `analyse.classify`, and `labelled_by` in the review says which it is.
A game shows one or the other and never some of each (`labelled_games.in_game`).

- Fixed rules decide, and no model.
  The top of the file says what they are.
- Their 36 numbers are in `rules_two.json`, each with what it means.
  They were chosen once and are fixed.
- The labels aim to feel like the ones players know from Chess.com.
  Chess.com does not publish its rules, so never say that a move would be called Great or a Miss there.
- Best is always the move that the app shows as the best, so Best never stands beside a better move.
- The rules have a win chance of their own, which is steeper than the one in the app and often more than 5 points away from it.
  So nothing outside that file may show its numbers, and the reasons, which have them too, are for the table and the log.
- A label that the rules are less than 60% sure of is a close call, and the review says between which two it was (`commentary.CLOSE`).
- The bands stay in `moves.cls`, and everything that is counted over several games goes by them or by the lost win chance: puzzles, patterns, mistakes per game, Progress and the benchmark.
  So a review can show a Mistake that Progress does not count.
  A move that the player tries, a line that the coach shows and a game between AIs have the bands too, because they have no second search and no game around them.
- A game is judged only when both searches of each of its positions are there with every depth, and is refused otherwise.
- Raise `move_labels.RULES` when a rule or a number changes.

`uv run chess-coach move-labels` puts the labels of the analysed games into the table `move_labels` (`src/chess_coach/labelled_games.py`).

- A worker needs about two seconds for each position, less or more by the game, and most of that is the full-size Stockfish.
  It holds one Stockfish of each size, which take up to 850 MB of memory together, so on a computer with little memory give `--workers` a small number.
  `--games 10` labels only the newest ten that have no labels.
- The app does the same by itself (`labelled_games.behind`): every job that analyses games leaves a job `labels` behind, which labels some games with two workers (see "Background jobs").
  The command is for all the games at once.
- Each game is kept in `parquet/move_labels.parquet` as soon as it is done, and all of them go into `coach.duckdb` when the command ends.
  The job puts each game there as soon as it has its labels.
  A rebuild of that database takes the file with it.
- A game is labelled again only when the rules have a new version, or when the app shows another best move than before, which `analyse --endings` can cause.
  Its searches are still in `depths.sqlite` then.
- It waits while a player on this computer has a job under way, and its processes get only the time that nobody else wants.
  It does not know of the jobs that `worker` does for the site.
  When the computer is busy with other programs for hours, there may be no labels for as long.
- A game that the rules refuse has the searches that lack something made once more.
  If that does not help it is left out, and the log says why.
- No other table changes, so accuracies, mistakes, patterns, puzzles and reports are the same before and after.

The tests read searches that were made once (`tests/searched.py`), so they need no Stockfish.

## The same marks every time

A game that is reviewed twice gets the same marks, on any computer and with any number of Stockfish processes.

- Every search starts with Stockfish's memory cleared (`ucinewgame`, in `stockfish.Engine.analyse`), so its answer hangs on the question alone.
  Before that, each process still remembered the positions it happened to get earlier, and a move close to a band (0.05, 0.10 or 0.20 expected points lost) got another mark from one run to the next.
- The searches behind the marks of a game end at a depth and never at a time.
  The coach's own searches have a time limit as well, because somebody waits, and one that is cut short can differ from computer to computer.
  Where a review has the position, the coach and the board quote the review's numbers.
- Another Stockfish build, another depth or another `HASH_MB` gives other marks.
  `stockfish.SEARCHED_BY` names what decides an answer: the kept searches are found under it, and `moves.parquet` has it in `engine`.

Games that were analysed before that keep their marks, and rows with the bare name of the program in `engine` are those.
Nothing analyses them again by itself.
Kept searches from before are not used any more, and they make room as the file fills up.
What was kept about puzzles and brilliant moves stays, because the rules did not change.

## Speed on Windows

Windows keeps a process without a window on the slow cores of the processor, even when the fast ones are idle.
On the laptop this was measured on, a depth-18 search took 19 seconds like that and 0.7 seconds otherwise.
So the server, every command and each Stockfish process ask for full speed for themselves when they start (`fullspeed.py`).
That changes no Windows setting, and Linux and macOS need nothing.

## Error events

`chess-coach events` writes one row per instructive moment in the player's analysed games to the `events` table.

- `missed_chance`: the opponent's previous move lost 0.10 or more expected points and his reply lost 0.05 or more.
- `error`: any other move of his that lost 0.10 or more (the Mistake and Blunder bands).
- Positions that were already decided are skipped: his win chance before the move under 15, or still over 85 after it.

Features (all from the stored engine analysis and the position, no new engine work):

| Column | Values and rule |
|---|---|
| `phase` | `opening` up to move 10, else `endgame` at 26 or fewer non-pawn points on the board (both sides, N/B 3, R 5, Q 9), else `middlegame` |
| `clock_band` | `under_1m`, `1_to_3m` (60 to 180 seconds), `over_3m`, `unknown` |
| `spent_band` | time spent on the move: `instant` (under 3 s), `normal`, `long` (over 20 s), `unknown` |
| `standing` | his win chance before the move: `losing` (under 40), `equal` (40 to 60), `winning` (60 to 85), `clearly_won` (85 or more) |
| `piece`, `played_capture`, `played_check`, `played_quiet` | what he played; quiet means no capture, check or promotion |
| `hung_moved_piece` | the engine's best reply captures the piece he just moved, and he ends the exchange on that square down material compared with before his move: what his move captured (plus any promotion gain) minus what the opponent wins there, starting with the engine's capture and then trading optimally (a static exchange evaluation, P 1, N and B 3, R 5, Q 9). Even trades and winning captures are not hung. This is stricter than the `hung` KPI, which `kpis` keeps unchanged as the benchmark |
| `left_piece_hanging` | the engine's best reply captures a different piece of his (not a pawn) that is undefended or attacked by a cheaper piece |
| `walked_into_mate` | the engine sees a forced mate against him after his move |
| `best_is_capture`, `best_is_check`, `best_is_mate`, `best_is_quiet` | what the engine's best move was |
| `missed_themes` | Lichess tagger themes of the engine's best line, with the opponent's previous move as the lead-in |
| `allowed_themes` | Lichess tagger themes of the engine's punishing line after his move, with his move as the lead-in |
| `eco`, `opening`, `opening_family` | from Chess.com; the family is the name up to its first Opening, Defense, Game, Gambit, Countergambit, Attack or System |

Lines given to the tagger are the whole engine line when it mates, otherwise its first three plies (move, reply, follow-up), because the stored lines carry no second-best move to say where the forcing part ends.
The tagger's length tags (`oneMove`, `short`, `long`, `veryLong`) are dropped for events.
The flat `features` column lists every true yes/no feature by name (for example `phase_endgame`, `best_is_capture`, `missed_fork`, `allowed_mateIn2`); it feeds the clustering, which leaves out the tagger's `equality`, `advantage` and `crushing` tags because they only restate the size of the swing.

The tagger is vendored, unmodified, in `third_party/lichess-puzzler-tagger/` (AGPL-3.0) and called through `src/chess_coach/tagger.py`; see `third_party/README.md`.

## Naming mistakes and games

`chess-coach classify` (`src/chess_coach/classify.py`) turns the stored analysis into names, so no model has to work out what went wrong.
The same game always gets the same names.

Every error event gets one of twelve patterns, the first rule that fits: missed a forced mate, walked into mate, moved a piece to a losing square, left a piece hanging, missed a winning capture, missed a tactic, allowed a tactic, let them win material, missed a strong check, slipped in the opening, slipped in the endgame, or slipped in the middlegame.
Each also gets its circumstances, such as short of time, played at once or while winning.

Every analysed game gets one of nineteen stories, such as "Winning, then lost it", "In trouble from the opening" or "Slipped away over several moves", and the move where it turned.
A game that was won because the other side resigned or left, while the player's win chance was 60 or less, is "They gave up a position that was not lost" and never a comeback.
The loser of such a game "Gave up a position that was not lost".
When it is not known how it ended, and the player's win chance does not show it either, it is just "You lost" or "You won".
What the player put right again decided nothing, so the story of a lost game is told from when they last stood level.
The move where a game turned is the loser's costliest one since they last stood level.
There is none when the loser's win chance was 40 or more at the end: the clock decided it then, or somebody who gave up.
A game that began from a set-up position had no opening, so nothing is said about one: its phases go by the pieces that are left, and it can be "Began in a losing position".

`get_mistakes` and the Progress screen rank the patterns by how much win chance they cost.
Below 20 analysed games they say the ranking is a first hint.

The clusters below are a second, unsupervised view.
They need far more games: with a week of them there are none, and the names above carry the coaching.

### Choosing what to search deeply

A full depth-18 analysis of one game takes a minute with one Stockfish, so a single game (`one_game.py`) is shared by as many as there are cores but one, 8 at the most, and begins with what matters: a depth-10 scan of every position, then depth 18 where the scan cannot be trusted, in the order of the game.
`experiments/triage.py` compared three ways to choose those moves, on 300 open Lichess games that none of the models had seen.

| Rule | Moves searched again to catch 95% of the mistakes (95% interval) |
|---|---|
| Plain threshold on the scan's loss | 24.1% (21.4 to 27.4) |
| Logistic regression, 17 features | 23.2% (21.3 to 26.3) |
| Boosted trees, 17 features | 22.5% (20.5 to 25.8) |

The trained models save one or two moves in a hundred, which is inside the noise, so the threshold ships and there is no model to maintain.
The rest is searched at depth 18 after that, so in the end the game is like any other.
Meanwhile `review.py` shows as much of the review as will stay.

With few pieces left (16 points without pawns: a rook and a bishop each) depth 18 can see a loss a move or two after the move that caused it.
So in every analysed game the marked moves of such an ending are searched again at depth 22, or 26 with pawns only, with the move before them by the same side, until no mark moves any more (`triage.endings`).
That is about four positions in a game.
Games that were analysed before that keep their marks until `chess-coach analyse --endings`, which searches only those positions, and then `openings`, `events`, `classify`, `cluster` and `puzzles`.

`one_game.add` then puts the rows of this one game into the tables, which takes a second.
Building the tables of all games again takes ten for a player with thousands, and gives the same rows, which `tests/test_one_game.py` checks.
Measured on a busy laptop with 3,700 games in the tables, a game of 45 plies had its first moment after 7 seconds and its whole review after 16; with one Stockfish and all tables built again it was over a minute.

## Error clusters

`chess-coach cluster` is a real unsupervised step over the events' yes/no `features`, not a hand-written taxonomy.

- Input: the features present in at least 10 events and 2% of events (and absent from at least 2%), as a 0/1 matrix, rows sorted by `event_id`.
- Candidates: k-means (10 restarts), Ward agglomerative, and average-linkage agglomerative on Jaccard distance, each for k = 4 to 10.
- Quality: silhouette on Hamming distance.
- Stability: the mean adjusted Rand index (ARI) between the full-data clustering and 20 clusterings fitted on bootstrap resamples (every event then assigned to the nearest resample centroid), and for k-means the mean ARI across 10 seeds.
- Size rule: groups with fewer than 15 events or 8 distinct games fold into "other" (`cluster_id` 0, not listed by the API); a candidate is valid when 4 to 10 clusters remain.
- Choice: the valid candidate with the highest bootstrap ARI, ties broken by silhouette.
  Every candidate's numbers are kept in `cluster_selection`.
- Seeded (`SEED = 20261220`) and run on sorted input, so the same data gives the same clusters.

Tables:

- `clusters`: `cluster_id` (1.. by share of loss), `title`, `summary`, `advice`, `fallback_title`, `labelled_by` (`claude` or `fallback`), `events`, `games`, `share_of_loss` (the cluster's share of all expected points lost across error events), `listed`.
- `cluster_features`: up to 8 per cluster, the features most over-represented in it (`lift` = share in the cluster / share across all events), among features held by at least a quarter of the cluster.
- `cluster_selection`: `algorithm`, `k`, `silhouette`, `boot_ari`, `boot_ari_sd`, `seed_ari`, `listed`, `other_share`, `valid`, `chosen`.

Every cluster gets a deterministic fallback title from its top features (what went wrong first, then the piece, the situation and the clock), which `chess-coach label` later replaces with a Claude-written one when Claude is available.

## Puzzles from his own games

`chess-coach puzzles` turns error events into puzzles in the `Puzzle` shape of `docs/api.md`, in three flavours:

- `missed_chance` (kind `tactic`), from `missed_chance` events: the position where the opponent had erred and the player missed the punishment, solved as himself, with the opponent's move as the lead-in.
- `refute_mine` (kind `tactic`), from events that lost 0.10 or more: the position after his error, solved from the opponent's side, with his move as the lead-in.
- `safe_move` (kind `safe_move`), from events that lost 0.10 or more: the position before his error; any safe move is correct.

Verification uses the same Stockfish build:

- Tactics: two lines at depth 20.
  The best move must be at least +200 centipawns or a forced mate for the solver, and the solver's win chance after it must beat the second-best move by at least 35 points (the Lichess generator's 0.7 on its -1 to 1 scale).
  A position with a single legal move is rejected, and a mate in one is accepted even when another mate in one exists, because the app accepts any mating move.
  The solution is built the way the Lichess generator does: the best move, the engine's best reply (depth 20), and so on while the solver's next move is still clearly best by the same test; it ends on a solver move and is capped at 5 solver moves.
  One-move solutions are allowed.
- Tactic candidates whose stored depth-18 score for the solver is below +1.00 are rejected without a new search (reason `not_winning_at_depth_18`), since they cannot plausibly reach +2.00 at depth 20.
- Safe moves: one search at depth 14 with as many lines as legal moves.
  A move is acceptable if the mover's win chance after it is within 5 points of the best.
  The puzzle is kept only if at least one move is acceptable and the move he played is at least 10 points worse than the best at this depth too.
  It is rejected (reason `too_many_safe_moves`) when more than 25% of the legal moves are acceptable, because then it is not a puzzle.
  Each safe-move puzzle stores `safe_moves` (acceptable moves) and `legal_moves`; fewer safe moves is harder, and `search_my_puzzles` can order by fewest safe moves first.
  `refutation` is the stored depth-18 engine line after his move (up to 8 plies).
- A second look at depth 18, the game-analysis depth, for every puzzle that passes, because depth 14 can rank moves a few points apart differently from a deeper search.
  The QA round of 2026-12-20 found safe-move puzzles that rejected a move Stockfish rated as good as the answer at depth 20.
  For a safe-move puzzle, a depth-12 scan picks the moves within 20 points of the best (at most 16), and those, the moves the first search accepted and the move he played are searched again at depth 18.
  A move is accepted if it is within 5 points of the best at depth 18, or if the first search accepted it and depth 18 puts it fewer than 10 points behind.
  The puzzle is dropped (reason `played_not_bad_at_depth_18`) if the move he played is not at least 10 points worse than the best at depth 18 too, and the 25% rule is applied again to the new list.
  For a tactic, the second look records the engine's line after the solution.
  Results are cached in `parquet/puzzle_refine.parquet` (`REFINE_VERSION`).

Every puzzle gets Lichess themes from the tagger (for tactics, the lead-in plus solution, tagged again with up to four plies of the engine's line after it so a one-move solution still gets its idea, such as the fork that follows; for safe moves, the refutation), plus its phase as a theme the way Lichess does, its opening, cluster and game details.
Its `explanation` is a few short sentences built only from engine numbers and moves, in the words a club coach would use (`explain` in `puzzles.py`, with helpers in `words.py`): what the first move does, the idea, the engine's line after the solution or the best move, and what he played.
It never repeats the solution or the accepted moves, which the app shows next to it.
Library puzzles get the same kind of explanation when they are served (`catalog.library_explanation`).
Ids are `mine:<game_id>:<ply>:<flavour>`, where `ply` is the ply of the player's move, so they are stable across re-runs.
`src/chess_coach/validate.py` checks every served puzzle (legal FEN, side to move matches `orientation`, legal solution of odd length, the lead-in leads from `fen_before_lead_in` to `fen`, legal acceptable moves, and so on); the tests and the `puzzles` command run it.

## Lichess library

`chess-coach library` downloads `https://database.lichess.org/lichess_db_puzzle.csv.zst` (public domain) and imports it into its own DuckDB file, `<data>/lichess/library.duckdb`, so rebuilding `coach.duckdb` never repeats the import.

- `puzzles`: `puzzle_id`, `fen`, `moves` (list), `rating`, `rating_deviation`, `popularity`, `nb_plays`, `themes` (list), `game_url`, `opening_tags` (list), `daily_date` (text, when it was a Lichess daily puzzle).
- `themes` and `openings`: every theme and opening tag with its puzzle count.
- `meta`: `source_url`, `source_bytes`, `imported_at`, `row_count`.

Lichess convention: `FEN` is the position before the opponent's move, the first move in `Moves` is that opponent move, and the solution starts at the second move.
When a library puzzle is served, the first move becomes `lead_in` and `fen` is the position after it.

## Brilliant moves

A brilliant move is a real sacrifice that is clearly the best move, holds against the best defence, and was needed.
The exact rule is in `docs/api.md` ("Brilliant") and in `src/chess_coach/brilliant.py`, and it is this app's own.
Chess.com does not publish its rule, so never say that a move would be called brilliant there.

The rule has two halves:

- **On the board** (`gift`, no engine): the other side can take a piece and come out at least 2 points ahead, and the player could have chosen not to allow it.
  What can be taken in return is counted by playing the captures out on the board.
- **With Stockfish** (`judge`, two lines at depth 18): the move is best, no other is close, the player is not worse after it, and the game was not won without it.

**In the library** (`library.index_brilliant`) only the first half is counted, because Lichess makes its puzzles so that the second half holds.
Of 175 of the puzzles found, 25 of each kind, our own Stockfish at depth 18 agreed about 172 of the 173 that the final rule keeps.
Only puzzles with popularity 90 or more, 300 plays or more and a rating deviation of 90 or less are looked at, which is 2,158,169 of the 6.2 million.
Bump `brilliant.VERSION` when the rule, the kinds or the score change, and the next `library` and `puzzles` make the lists again.
`publish` sends the hosted copy the list that `library` made last, and says which rule that was, so the new list goes up only after `library` has run.
The table below and the 172 of 173 were counted before version 4 of the rule, which no longer charges a move that takes back with what the other side had won by taking first, so they will shift a little at the next `library`.

| Rating | Check | Queen | Left | Exchange | Capture | Quiet | Underpromotion | All |
|---|---|---|---|---|---|---|---|---|
| 400 to 799 | 425 | 1,908 | 67 | 51 | 19 | 1 | 0 | 2,471 |
| 800 to 1199 | 13,358 | 6,438 | 1,760 | 1,730 | 799 | 164 | 27 | 24,276 |
| 1200 to 1699 | 31,385 | 33,165 | 7,401 | 10,930 | 3,877 | 1,881 | 47 | 88,686 |
| 1700 to 2199 | 24,372 | 20,438 | 12,463 | 7,079 | 6,284 | 4,270 | 87 | 74,993 |
| 2200 and up | 5,072 | 3,248 | 4,076 | 1,323 | 1,872 | 1,676 | 23 | 17,290 |
| All | 74,612 | 65,197 | 25,767 | 21,113 | 12,851 | 7,992 | 184 | 207,716 |

Only the first move of the answer counts.
A puzzle whose sacrifice comes later in the line has Lichess's theme `sacrifice` and is not in the list.

**The score** says how hard the move is to see, from 0 to 100.
It adds up traits of the move, such as giving no check, going backwards or standing where a pawn can take it.
Each trait weighs what it adds to the rating of a puzzle, fitted on 9,488 library puzzles that pass the first half, with the length of the answer, mates and endgames allowed for.
The fit explains about a quarter of the differences in rating (R² 0.26), so the score orders moves and does not measure them.

**In the player's games** (`brilliant_games.py`, part of `chess-coach puzzles`) both halves are checked, for moves that either side played or missed.
What the analysis has stored and the count on the board settle most moves, and Stockfish then looks at the few that are left: 21 searches for 45 games.
The answers are kept in `parquet/brilliant_checks.parquet`.
The table `brilliants` has a row for each: `game_id`, `ply`, `mine`, `found` (false when it was missed), `fen`, `uci`, `san`, `kind`, `score`, `win_after` and `win_otherwise`.
A review marks a brilliant move that was played, and says of a mistake when the better move was a brilliant one.
When the move has the label of an inaccuracy or worse, that label stands and the mark goes (`review._merged`).

**Why it works** (`brilliant_why.py`, `POST /api/brilliant/why`) asks Stockfish what happens when the piece is taken and when it is left alone.
It looks to depth 18 like the lists, and to depth 26 before it says that a move is not brilliant, or that a reply leaves the player much less than the move is worth.
The sentences are made by code from its lines: what is won, how soon it is mate, or how the player stands when nothing is won back at once.

`brilliant_section.py` puts the section together: the kinds and levels with their counts, the player's own moves, and the move of the day.
The move of the day is one of the hardest to see among 20 drawn by the date at the player's level, so it is the same all day.
Its set is found again by its title.

## Training sets

`training.build` makes a set by rule, for the app and for the coach.
`Wish` holds what was asked for: a kind of mistake, themes, an opening, brilliant moves, a level, or only puzzles that come back.

- **Level**: library puzzles are rated from 50 under to 350 over the player's rating (`config.level`), because puzzle ratings on Lichess run higher than ratings on Chess.com.
  A level that is asked for by name has fixed ratings, `LEVELS`, which meet, so that every puzzle belongs to one.
- **Where from**: a mix takes up to half from the player's own games, one from each game before a second, and the rest from the library.
- **Coming back** (`comeback.py`): a puzzle that was not solved at the first try is due again the next day, then after 3, 7 and 21 days, and after that it is done with.
  A day begins at 4 in the morning where the player is, so one evening is not two days for somebody who plays past midnight.
  A wrong answer starts again at the next day, and solving it before it is due changes nothing.
  A good move that is not the answer is not wrong: it brings nothing back, and one that was due waits as long again.
  Up to one puzzle in five of a set is one that is due.
  It is worked out from `attempts`, so there is no table for it.
- **Different ideas**: at most a third of the library puzzles turn on the same idea, when there are enough others.
- **Order**: from easier to harder, with the player's own spread among the others, and not two from one game or with one idea in a row when one of the next few is different.
  In a set of brilliant moves the score counts beside the rating.

The player's own puzzles have no rating.
Among themselves they are ordered by what makes library puzzles harder, fitted on about 20,000 of them (R² 0.36): each extra move of the answer adds 240 points, a first move that takes something 230 more than a check, a quiet first move 350 more, and a mate in one is 100 easier.

## How strong each step of Stockfish is

`src/chess_coach/steps.py` has ten steps for Stockfish as an opponent.
Steps 4 to 10 are Stockfish's own Skill Level at a small depth.
It has nothing weaker than step 4, because even its lowest level sees every capture, so steps 1 to 3 make a beginner's mistakes on purpose.
Stockfish looks at every legal move, and then the opponent does not think of some of them, overlooks some threats, and likes one harmless move better than another for no good reason.

`experiments/strength.py` measured how much win chance each step gives away a move, so that a game can start at the step nearest the player (`strength.py`, `GET /api/strength`).
All ten played the same 301 positions, from 102 of Stockfish's own games, judged to depth 18 as the player's games are, and only positions with a win chance of 10 to 90 count.
A blunder here is a move that gives away 20 points of win chance or more.

| Step | Given away a move | 95% range | Blunders | Less than the step before, in how many resamples | Points against the step before, in 40 games |
|---|---|---|---|---|---|
| 1 | 13.4% | 11.7 to 15.3% | 25% | | |
| 2 | 10.8% | 9.5 to 12.3% | 19% | 99.7% | 71% |
| 3 | 8.3% | 7.2 to 9.5% | 13% | 99.9% | 70% |
| 4 | 4.9% | 4.0 to 5.8% | 6% | 100% | 74% |
| 5 | 3.6% | 3.1 to 4.1% | 3% | 100% | 88% |
| 6 | 2.8% | 2.3 to 3.3% | 2% | 99.5% | 91% |
| 7 | 2.4% | 2.0 to 3.0% | 1% | 91.6% | 86% |
| 8 | 1.7% | 1.5 to 1.9% | 0% | 100% | 89% |
| 9 | 1.3% | 1.1 to 1.5% | 0% | 100% | 78% |
| 10 | 0.6% | 0.5 to 0.8% | 0% | 100% | 100% of 16 games |

- Ranges are from resampling whole games, because the positions of one game are not independent.
- Step 7 is the only one this measure does not clearly tell from the one before it; the games do.
- The points are give or take 9 to 14.
- Step 1 is still better than knowing nothing: in 40 games each it took 90% of the points from a player of random moves, and 86% from one that always takes the most valuable piece it can.
- The tenth step's 0.6% is mostly the noise of comparing two searches, so it is the floor of the measure and not real mistakes.
- It compares how much is given away, not how, and it is not a rating.
  No person has played these steps to say how they feel.

The same measure for people, from the rapid and classical games with an analysis in the first 150 MB of Lichess's open file for March 2024:

| Lichess rating | Games | Given away a move | Blunders |
|---|---|---|---|
| 600 to 799 | 391 | 7.2% | 10.5% |
| 800 to 999 | 1250 | 6.5% | 9.0% |
| 1000 to 1199 | 2407 | 5.6% | 7.4% |
| 1200 to 1399 | 3691 | 5.0% | 6.2% |
| 1400 to 1599 | 4616 | 4.5% | 5.4% |
| 1600 to 1799 | 4728 | 4.0% | 4.3% |
| 1800 to 1999 | 3799 | 3.6% | 3.7% |
| 2000 to 2199 | 2070 | 3.2% | 3.1% |
| 2200 to 2399 | 816 | 2.7% | 2.4% |
| 2400 to 2599 | 201 | 2.1% | 1.7% |

- A player without ten analysed games gets the step nearest to what people with their rating give away, and step 1 when they say they are new.
- Only games that somebody chose to have analysed are in it, and the analysis is Lichess's own and not one to depth 18, so it is a rough guide.

## Games between AIs

Two sides play a whole game while the player watches: Claude models on this machine's Claude login, Stockfish at one of its steps, or the player.
`aigame.py` plays a game, reviews it and reads the files back, and `arena.py` runs one at a time for the app.

- A model gets the position, the moves so far and the legal moves, and no engine and no tools.
  A move that is not legal is refused, counted and asked for again, and three in one turn lose the game.
- Stockfish labels the moves when the game is over, as in a game review.
- Each game is one JSON file, written after every move: in `ai-games/` in the data folder for the app, and in `ai-games/` in the repository for `chess-coach ai-game`.
- After a restart a game waits until somebody resumes it, because it uses the Claude plan.
- A game never uses an API key: it stops when it finds that it would.
- `CHESS_COACH_AI_GAMES=0` turns them off, and on a hosted copy they are always off.

## API

`uv run chess-coach serve` serves every endpoint in `docs/api.md` with FastAPI and uvicorn on `127.0.0.1:8000`.

- `CHESS_COACH_TOKEN`: when set, every `/api` request except `/api/health` needs `Authorization: Bearer <token>`; otherwise `401` with the contract's error body.
- `CHESS_COACH_ALLOWED_HOSTS`: the names, with commas between, under which something in front of the backend may be asked, such as the Expo dev server through a tunnel.
  `.exp.direct` stands for every name under `exp.direct`, and `start.ps1` sets that for the phone.
  `localhost` and IP addresses need no naming; a request passed on from any other name gets `403` (`guard.py`).
- `CHESS_COACH_MODEL`: the coach's model, `claude-opus-5-5` by default.
- `CHESS_COACH_DATA_DIR`: the data directory, as for every command.
- Every non-2xx response has the body `{"error": {"code", "message"}}`; invalid input is `400 bad_request`, a missing pipeline database is `503 unavailable`.
- `/api/profile` `suggestions` are built from the real clusters and his most played opening family.
- Puzzle sets keep a snapshot of their puzzles in `state.sqlite`; when served, each puzzle is refreshed from the databases (so new cluster titles show) and falls back to the snapshot if a pipeline run dropped it.
- `/api/health` reports `claude` as `ready` or `unavailable`: one tiny request at startup checks that Claude can be reached, and every chat turn updates it.

## The coach

`POST /api/chat` runs Claude through the Claude Agent SDK for Python (`claude-agent-sdk`), streaming server-sent events as `docs/api.md` describes.

- Tools, defined in-process in `src/chess_coach/coach/tools.py`, each returning compact JSON: `get_profile`, `search_my_puzzles`, `search_library_puzzles`, `list_openings`, `create_puzzle_set`, `get_training_history`, `analyse_position` (Stockfish, depth 18 by default and 22 for a strong player, up to 5 lines, each cut before the move after which its score is no longer right: `explain.that_hold` searches its last position once more), `query_data` (one read-only SQL query in the sandbox described under Storage, 200 rows, 10 seconds), `explain_move` (why one move is good or bad, see below), `find_thrown_games` (games the player was winning and did not win, with the move that did it), and the three board tools described under "The shared board".
  The others are for games, training sets, brilliant moves, practice games, lessons, the path, the plan for the week, the notes and memory.
  [`docs/shared.json`](../docs/shared.json) names every tool with its label.
- What the coach is told is in `src/chess_coach/coach/playbook/`, in small files whose [README](src/chess_coach/coach/playbook/README.md) explains the layers.
  The system prompt holds who the coach is, the rules that always hold and which tool each question starts with.
  How to do one job (review a game, build puzzles, teach an opening) comes with the first result of that job's tools, once in a conversation.
- How an answer comes to be is in `src/chess_coach/harness/`, one file a step, from the search for material to the marking of the answer. Its [map](src/chess_coach/harness/MAP.md) says how to change a sentence or a number and see what it did.
- Isolation: no built-in tools (`tools=[]`), no user, project or local settings, `CLAUDE.md` files or plugins (`setting_sources=[]` plus `CLAUDE_CODE_DISABLE_CLAUDE_MDS=1`), no skills (`skills=[]`), no other MCP servers or claude.ai connectors (`strict_mcp_config=True`, `ENABLE_CLAUDEAI_MCP_SERVERS=false`), no auto memory (`CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`), `permission_mode="dontAsk"` so anything not pre-approved is denied, and a dedicated empty working directory, `<data>/coach_workdir/`.
  Claude Code still lists its bundled skill names and built-in plugins in the session metadata, but without the Skill or Agent tools the coach cannot use them.
- Sessions: a conversation has an id of its own, the `session_id` the app sees, and its first turn creates an Agent SDK session whose id is kept beside it (`chat_sessions.sdk_session_id`); later turns resume that one.
  SDK sessions are stored by Claude Code under `~/.claude/projects/`, so a conversation continues after the API restarts.
  A second turn while one is running gets `409`; `POST /api/chat/{session_id}/interrupt` stops the running turn and the stream ends with `done`.
  A turn goes on when its reader leaves: the request stays open until the answer is finished and kept, and `GET /api/chat/{session_id}` reads it back.
  The next question ends one nobody is reading.
  The stream sends `: ping` every 10 seconds while a turn runs.
- When the app sends the board with a message, a short description of it goes before the message (see below).

### Keeping a small model right

The hosted copy talks through a small, cheap model, which words an answer well and works out a chess position badly.
So everything that can be worked out is worked out by code, and the model is asked only what code cannot answer.

- `coach/facts.py` says what happens on a board from the player's side: "your queen takes their knight on d5", who has what, who is ahead and by how much.
  From that it writes the whole answer to "why is this move bad": what the move gives up, what comes next, who is better before and after, and what was better and why.
  The board block and `explain_move` use it, so no model has to work out who "Black" is or add up pieces.
- `coach/first.py` runs the tool that a question plainly needs before the model is asked: the move that is named, the last wrong try, the costliest move of a game played on, the best move when the question is about the position, the mistakes that repeat, the games thrown away.
  It goes by fixed rules, and a question that no rule knows runs nothing: the model then picks its tools itself.
- `coach/ready.py` answers a plain question from that result, and the model is not asked at all.
  Plain means one of a few kinds: why a move is bad, which of two is better, whether they can just take, who is better, what is left, what comes next, how a game played on went, a clue to the puzzle on the board, what to work on, and the game that was thrown away.
  A small model asked to repeat those answers often added a wrong reason of its own.
  Anything longer or more open, such as a plan or "how do I stop doing this", goes to the model with the same facts.
- `coach/stands.py` says how the position on the board stands, for "what are my chances?" where no such result is about that position: at the start of a game, at its end, or on another board than the one they talked about.
- `coach/proof.py` reads the model's answer before the player does.
  A move, a percentage, a count, a claim about who is better or a piece on a square that no tool returned sends the answer back to the model once, with what is wrong.
  A sentence that is still wrong after that is cut, and when nothing is left the player gets the tool's own words.
  An answer over 60 words goes back once to be made shorter, unless the player asked for detail.
  An answer that was cut off, at the most a reply may have, by the provider's filter or because the line broke, goes back once as well, and when it is cut off again it ends with its last whole sentence.
  A tool call that was cut off does not run.

The last two apply to OpenRouter models only (`coach/openrouter.py`).
Claude gets the same facts and the same first look-up, and picks any other tool itself.

### The shared board

The app's Practice pane holds a board that he and the coach share (`BoardState` and `BoardEvent` in `docs/api.md`).
The code is in `src/chess_coach/coach/board.py`; the tools share up to three Stockfish processes (`coach/engine.py`), and a fourth search waits for one to be free.
A process that says nothing for a minute, or dies, is replaced and the search is done again (`stockfish.Engine`, which the pipeline uses as well, with five minutes).
How long a search takes is no reason to stop it, because a busy computer is not a broken engine.
In the pipeline a position that fails twice is left for the next run, and the run goes on.

From the app to the coach:

- Every message can carry the board: what it is used for, the moves played since the coach last saw it with who played each, the position on screen, and his answer to a find-the-move.
- `parse_state` checks it with python-chess: every FEN legal and every move legal in order, or the request gets `400`.
- `describe` turns it into a block of a few lines that goes before his message: the mode (for a puzzle, the set, its place, how it went and the puzzle as the database has it), his wrong tries, the moves since the coach last looked, the position on screen and whether he stepped back.
  It says which side the player has, what each side has on the board and who is better, all in "you" and "they".
  For the last wrong try in a puzzle it adds what the move runs into, for a game played on the move that cost the most, and for an answer to a find-the-move what Stockfish says after it (depth 14).
- An answer is graded by the backend against the answers stored with the event, never by the app's word.

From the coach to the board, three tools, each checked before the app sees anything:

| Tool | What it does | Checks |
|---|---|---|
| `show_position` | A position, with up to 6 arrows (`good`, `bad` or `neutral`), up to 8 highlighted squares and a caption of at most 120 characters. | Legal position; arrows and squares real. Returns White's chance and Stockfish's line at depth 16 to the coach. |
| `show_line` | A line of 1 to 16 moves from a position, with an optional note of at most 80 characters per move. | Every move legal. Returns each move's band (see "Conventions") from Stockfish at depth 12, so a bad move in the line is never described as good. |
| `set_find_move` | A move for him to find, with a prompt of at most 100 characters. | The answers come from Stockfish by the puzzle rules: every mate in one if there is one; otherwise, at depth 18, one clearly best move (+2.00 or a mate and 35 points of win chance above the second best); otherwise every move within 5 points of the best (depth-12 scan, then depth 18 on the 16 nearest), refused when more than a quarter of the legal moves count. A position from a puzzle keeps the puzzle's answers. |

| `explain_move` | One move the player asks about, from any position the board accepts, with the 5 moves by each side that Stockfish expects after it (1 to 7). | The move is legal there. Depth 18 before and after the move, or 22 with few pieces left and 26 with pawns only, at most 2.5 seconds each and both at once. Returns the verdict, the review's own sentence on why, what each move of the line does, what it costs each side, and the same for the better move, which is held back while the player is still solving. The line is told only as far as it makes its point, and stops where a count of the pieces means something. The notes on the board are the same words. |

The coach names a position by `game_id` and `ply` (the position before that move, from the `moves` table), by `puzzle_id`, or by FEN, and can play `moves` from it first.
A FEN is accepted only if the position is in his games or the puzzles, or the coach has seen it in this conversation: in a board he sent, a Stockfish line from `analyse_position`, or an earlier board event.
`teach` and `start_practice_game` take a FEN from the coach on the same terms (`board.given_position`), `teach` only with the `moves` that are taught from it, and a button of the app brings its own position, which is taken when it is a legal one.
A line that the coach gives `teach` is labelled by Stockfish first, as in `show_line`: the labels go back to the coach, and a line in which a move of the player's side is a mistake or a blunder is refused.
Positions match on the piece placement and the side to move.
The conversation's positions are kept in memory, so after a restart the coach can still use his games, the puzzles and the board he sends with each message.
Each event is stored in `board_events` and sent to the app as the chat event `board` after the tool's `tool_end`.
Each find-the-move search stops at depth 18 or after 8 seconds, whichever comes first: in sharp positions the lite engine needed up to 17 seconds for one depth-18 search, and the coach waits for the tool.
A position from a puzzle needs no new search beyond a depth-12 score for each answer, because the pipeline already proved them.
Every tool call logs how long it took to `logs/backend.log`.

### Authentication

For local testing the coach uses the Claude Code login already on this machine; no key is stored in the repo.
This is for local testing only.
For production, create a Console API key and start the server with it in the environment:

```
ANTHROPIC_API_KEY=sk-ant-... uv run chess-coach serve
```

Claude Code's authentication precedence ranks `ANTHROPIC_API_KEY` above the subscription login, and the Agent SDK runs Claude Code non-interactively, where a present key is always used, so nothing else changes.
Anthropic does not allow a claude.ai login to power a product offered to others, which is why the login is for local testing only.

A key is billed for every answer, so the day's limit holds for Claude on a key as it does for the paid coach: `CHESS_COACH_DAILY_USD`, 1 dollar unless set, from midnight UTC, with each player's part of it when there are more.
Before each answer 0.50 dollars are set aside (`MOST_AN_ANSWER_USD` in `coach/chat.py`), Claude Code is told to stop the answer at that cost, and what the answer did cost takes their place when it is over.
An answer that Claude was asked for and that never says what it cost counts as the 0.50.
One that is stopped before Claude is asked, or that never reaches Claude Code, costs nothing.
When the day has no room for another answer, the player reads "The coach has used up today's budget. It is back tomorrow at 8:00 am.", by their own clock, as with the coach on OpenRouter.
The one question at each start of the server is counted the same way, with 0.05 dollars set aside, and is not asked when the day has no room for it: `/api/health` then says `unavailable`.
The pipeline's `label` step is counted the same way too, with 0.05 dollars set aside for each pattern it names, and a pattern keeps the title the code gave it when the day has no room.
So with a key, set `CHESS_COACH_DAILY_USD` well above 0.50.
The server knows that a key pays from `ANTHROPIC_API_KEY` in its environment, and from what Claude Code says in every session about where its credential came from, so a key that only Claude Code knows of is counted from its first answer on.
On the Claude plan nothing is counted and nothing is stopped.
The two amounts are a judgement and were not measured.

### Background jobs

Fetching games and analysing them take minutes, so both run as jobs in a process of their own (`src/chess_coach/jobs.py`).
The app, the coach and the MCP server start the same jobs and read the same rows in `state.sqlite`; asking twice for the same thing returns the job that is already running.
Only one job at a time changes one player's data.
A single game holds the lock only while it is put among the others, so it can be looked at while a hundred older ones are.
Somebody waits for it, so it runs at the usual priority, and so do the first games of a new player.
A refresh runs below it.
A job that has analysed games leaves another one behind, `labels`, for the labels of their moves (`jobs.label_after`).
It takes some minutes, nobody waits for it, and no page or answer of the coach tells of it: `jobs.active()` leaves it out unless it is asked for.
It runs below the usual priority and searches nothing while any player on this computer has another job.
A later one takes its place and its games, so that a game somebody has just asked for is labelled first.
Jobs of different players run side by side, so a review of one game does not wait for the first look at all the games of a new player.
`job_status` with `wait` holds for up to 45 seconds until there is news, so the coach can answer about a new game in the same turn.

### Opening lessons

`draft_opening_lesson` builds three to six lines from the opening book, the player's own games and Stockfish.
For somebody at `strong` or `master` the lines part at the first position where they have more than one good move, with a line for each of up to three of those.
The coach writes only the words.
`create_opening_lesson` refuses a note that names a move outside the lines, or that says something about who has more material or who is better that the board and Stockfish do not.
`correct_opening_lesson` changes the words of a stored lesson, with the same checks.

### An opponent

`look_at_opponent` says what somebody the player will meet usually plays, from their newest 100 public games (`src/chess_coach/opponent.py`).
It counts them for the question in hand and keeps nothing: no file, no row, and no player is made of them.
What the coach answers stays in the conversation, like every answer.

## The MCP server

`uv run chess-coach mcp` serves the coach's tools over stdio to any MCP client (`src/chess_coach/mcp_server.py`).
The connected Claude does the talking.
The server opens no port.
It calls no model, with one exception that is off unless the owner turns it on: with `CHESS_COACH_JEV=1` and an `OPENROUTER_API_KEY`, `search_knowledge` sends the question to Jev over OpenRouter, and with `CHESS_COACH_MEANING=1` to the model for the meaning as well, both within the day's limit (`CHESS_COACH_DAILY_USD`).
The tool is then announced with `openWorldHint` true.
`CHESS_COACH_MEANING=1` without Jev calls no model there.

```
claude mcp add --scope user chess-coach -- uv --directory /path/to/chess-coach/engine run chess-coach mcp
```

The tools are the same functions the app's chat uses, from `src/chess_coach/coach/tools.py`.
Those that need the app's board or its buttons are left out, and others take their place:

| In the app | Over MCP |
|---|---|
| `show_position`, `show_line` | `show_board`: the position drawn in text, with a link that opens it on Lichess |
| `set_find_move`, and playing a set on the board | `next_puzzle` and `answer_puzzle`: one puzzle at a time, graded by the backend |
| A practice game played on the board | `play_practice_move`: the player's move with Stockfish's reply, or the last move taken back |
| `offer_choices` and `watch_solving` | Nothing: they are buttons and a way of watching that only the app has |
| The system prompt | `start_session`: the same rules, what was agreed before, and how fresh the data is |

It also offers three prompts (`coach`, `review-last-game` and `weekly-check`) and the chess notes as resources.
`remember`, `get_memory` and `update_memory` keep goals, sessions and things to check next time in `state.sqlite`, so the app and every connected Claude share them.

The server follows the same playbook as the app, so a question about last night's game does not load the notes on opening lessons.

## Evals

`uv run python -m evals.run` asks the coach what a player would ask and checks the answers by code, over MCP or through the app's chat.
It uses a made-up player whose data is known, and never the real one.
[evals/README.md](evals/README.md) says what is checked and how to use a failure.

## Chess notes

`src/chess_coach/knowledge/` holds short original notes, one idea each, in Markdown.
They cover the rules, tactics, mates, endgames, plans, openings, study, tournaments, chess words, famous games and players, and each says who it is for.
The eight under `first-steps` are lessons for somebody who has never played, and the walks teach them in their own words (`coach/first_steps.py`).
The API gives them to the app (`GET /api/encyclopedia`), and the coach and the MCP server look things up in them.
The format is at the top of `src/chess_coach/knowledge.py`.

A board in a note makes a claim, such as `best Nxe5`, `mate in 2`, `draw` or `white better`.
`chess-coach knowledge` proves every one: by the rules, with Lichess's endgame tablebase up to seven pieces, and with Stockfish at depth 22 for the rest.
All of them take a long time, so `chess-coach knowledge openings/vienna` checks only the notes whose id starts with that.

The line of an ending also says what to teach on the way: a move with `!` is one for the player to find, and words in `{}` are said with the move before them.
The lesson is for the side that wins, or that has to hold the draw.
Many moves can win an ending, so `knowledge/endings.json` holds the moves that keep the result at each position a lesson asks about, taken from the tablebase.
Write it again with `chess-coach knowledge --endings` after changing such a line; the check says so when it is out of date.

The moves of a famous game come from the public page that its note names.

The search needs no model and no service.
It is SQLite's full-text search, with everyday words and misspellings put right (`src/chess_coach/notesearch.py`).
`tests/data/questions.tsv` holds over four hundred questions as people ask them, and a test says how many must find the right note.
Do not copy a book or a paid course into them.

## The shelf

The notes and the free books, cut into passages of at most 220 words, and one search over all of them (`shelf.find`).
It looks by words, by meaning and by the position on the board, and adds up the places that each of them gives.
`harness/1-find.md` has its numbers, and `python -m evals.finding` says how often the right passage is found.
With `CHESS_COACH_JEV=1` the coach on a paid model gets its notes from here (`coach/streams.py`), and without it nothing in the app asks the shelf.
The books are only read by the evals so far, which say whether a passage of theirs would have helped.

- By meaning needs numbers for every text, which `qwen/qwen3-embedding-8b` makes over OpenRouter.
  `CHESS_COACH_MEANING=1` with an `OPENROUTER_API_KEY` turns it on, and what a player asks then goes to that model.
  All the passages cost a fraction of a cent, and only new or changed ones are paid for.
- Without it, or when it is late, the search goes by words and position.
- `chess-coach shelf build` writes `<data>/shelf/shelf.sqlite` anew. Run it after the notes or the books have changed.

The hosted copy can have the same shelf in its Postgres, with pgvector.
Nothing makes it by itself, and until then that copy searches the words of its notes.

1. Build the shelf here with `CHESS_COACH_MEANING=1`.
2. `uv run --env-file ../.env chess-coach shelf push` makes the schema `chess_shelf` and fills it, in one step.
   It turns on the extension `vector` if the project does not have it, and touches nothing of the players.
3. Put `CHESS_COACH_JEV=1` and `CHESS_COACH_MEANING=1` in `.env`, and deploy with `--settings`.
   With one of them off, the shelf is not asked, or not by meaning.

`DROP SCHEMA chess_shelf CASCADE;` in Supabase's SQL editor takes it away again.
A new push puts everything in place of the old, and who searches meanwhile finds the old.

## Conventions

- Engine: Stockfish 19 lite, single-threaded (npm `stockfish@19.0.1`, the `stockfish-19-lite-single.js` build, the one Chess.com runs in the browser), run through Node, depth 18 for game analysis, with its memory cleared before every search.
- Engine analysis is slow: about 1 second per position per worker, so analyse only the games you need.
- Win chance uses Lichess's published logistic: `50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)`, with mates stored as +/-10000 centipawns.
  `stockfish.chance` makes of it what people are told: whole percent, between 1 and 99 unless there is a mate, with White's rounded and Black's the rest of 100.
- Per-move accuracy uses Lichess's published formula: `103.1668 * exp(-0.04354 * (win_before - win_after)) - 3.1669`, clamped to 0-100, from the mover's point of view.
  That is the `accuracy` of a row in `moves`.
- A game's accuracy (`game_accuracy.py`) is worked out from Stockfish's scores of the whole game, and is not an average of its moves' accuracy, which is near 90 for almost every game.
  - Each score becomes a win chance by a curve of its own: a small lead counts for little, and the chance stays between 10 and 90 until a mate is forced, when it is 100 or 0.
  - The game is read from its end.
    A position is worth at least what it was worth after the move that was played, and exactly that when the move was Stockfish's first choice.
    So a first choice costs nothing, also when the next search disagrees with it, and any other move is taken to give away at least half a point.
  - What a move gave away becomes a cost from 0 to 100 by Lichess's formula, and the accuracy is 100 less 2.34 times the average cost, never under 0.
  - The costs are worked out over the whole game first, and then divided into sides and phases.
    A side without a move has no accuracy, which is not a 0.
  - A number about several games is an average of the games' own accuracies, and in the KPI report their median.
  - It comes close to Chess.com's and will not match it.
    It was tested twice on rapid and blitz games that its numbers were not chosen from.
    In 25 games of one player and their opponents, all rated between about 700 and 1200, it was 1.8 points off on average and 6.5 at the most.
    In 38 public games of other players, rated from under 300 to over 1200, it was 3.7 points off on average (95% range 2.7 to 4.9) and 21.0 at the most.
    It can be further off in games with many mistakes: for the nine scores in the second test that Chess.com put under 40, it was 7.6 points off on average, and too low for six of them.
    It is little tested in bullet games and for players rated over 1200, and may be further off there.
- The bands of `moves.cls` are Chess.com's published expected-points-lost bands: Best (the engine's move), Excellent (under 0.02), Good (under 0.05), Inaccuracy (under 0.10), Mistake (under 0.20), Blunder (0.20 or more).
  A review shows the labels of `move_labels` instead once its game has them (see "Labels close to Chess.com's").
- Benchmark: the games that ended in the 30 days before the player's coaching began, of the kind their numbers are about, which is rapid unless set.
  Both are settings ([below](#what-coaching-goes-by)).
  For a player who has none, their last 20 games are compared with the ones before.
- A single game is noise; about 20 games are needed before calling a change.
- Timestamps are stored in UTC and shown in the player's time zone, which is Perth's (AWST, UTC+8) unless set.

## What coaching goes by

These are optional settings of a player: in `.local/player.json` for the usual one, or in their entry of `.local/players.json`.

| Setting | Variable | What it is |
|---|---|---|
| `coaching_start` | `CHESS_COACH_COACHING_START` | When coaching began, such as `2026-11-01T11:45` in the player's time zone. The 30 days before it are the benchmark. |
| `coaching_focus` | `CHESS_COACH_COACHING_FOCUS` | What they agreed to work on, in a sentence the coach is given. |
| `time_zone` | `CHESS_COACH_TIME_ZONE` | Such as `Europe/London`; `Australia/Perth` unless set. |
| `time_class` | `CHESS_COACH_TIME_CLASS` | The kind of game their numbers are about: `rapid` unless set, or `blitz`, `bullet` or `daily`. |

The variables win over the file, and the file is left out when `CHESS_COACH_USERNAME` names somebody else than it does.
`publish` sends the settings along in `shared/manifest.json`, and the hosted copy takes them from there.

## Development

```
uv run ruff check
uv run ruff format --check
uv run pytest
```

The tests keep the state in SQLite.
With `CHESS_COACH_TEST_PG` set to a Postgres connection string, such as `host=127.0.0.1 port=5432 user=postgres password=test dbname=postgres`, they also check that Postgres gives the same answers.
Use a throwaway database, because the tests delete every schema in it whose name starts with `chess_coach`.
All the tests together run in four processes, and each makes a database of its own beside it, such as `postgres_gw0`.

## The coach on OpenRouter

The coach uses the Claude login on this machine.
Where there is none, it can use a model from OpenRouter, which costs money for every message.

- `CHESS_COACH_PROVIDER=openrouter` turns it on; having a key does not.
- `OPENROUTER_API_KEY` is the key.
- `CHESS_COACH_DAILY_USD` is the most a day may cost, from midnight UTC; 1 dollar unless set.
  With more than one player, each can use at most 60% of it (`state.ONE_PLAYERS_PART`).
  Claude on an API key counts towards the same limit (see "Authentication").
- `CHESS_COACH_MODEL`, `CHESS_COACH_EFFORT` and `CHESS_COACH_ROUTE` change the model (`deepseek/deepseek-v4.1-flash-1214`), its reasoning effort (`medium`) and the providers tried first.
  `MODELS` in `coach/openrouter.py` has the providers and the highest price for each model that was measured; `qwen/qwen4-35b-a3b` is the other one.
- Every request demands of whoever answers that nothing is kept after the answer and nothing is trained on (`PRIVACY` in `coach/paid.py`).
- A question that the notes know gets their checked answer, word for word: the model only says which question it is (`coach/known.py`).

## What the coach reads before it answers

With `CHESS_COACH_JEV=1` and an `OPENROUTER_API_KEY` a question about chess in general is looked up before the coach speaks (`coach/streams.py`).
The search over the shelf brings back a wide list of passages, Jev, a small model that only decides, says of each whether it answers, and the best one or two go in.
When none answers, the coach is told that.
It works for the coach on Claude, for the coach on OpenRouter and for `search_knowledge` in other programs.

- It costs about 0.01 cents a question and takes about 1.4 seconds. The coach on OpenRouter looks for a checked answer meanwhile, and Claude gets ready.
- What the player writes then goes to Jev's maker, TypeSafe, and with `CHESS_COACH_MEANING=1` to the model for the meaning as well, for the coach on Claude too.
  Both are told to keep nothing.
- Nobody waits long for Jev (`patience` in `harness/2-choose.md`). When it is late, the first two passages of the search go in, with a word that nobody has checked them.
- Without the setting, and when the search fails, the coach looks things up as it did before.
- `harness/2-choose.md` and `harness/3-streams.md` say what each step does. `chess-coach traces <n>` shows every passage with how sure Jev was of it.

## More than one player

There are four ways to be a player here:

- The usual one, from `.local/player.json` or the environment.
- Those in a list, which a hosted copy has too (below).
- Those who were added in the app (`players_api.py`, `POST /api/players`), with an account on Chess.com or Lichess, or with none and only how well they play.
  Each has a folder `<data>/players/<id>/`, with a `player.json` that says who they are and everything of theirs beside it.
  Removing one renames that file to `player.removed.json`, so nothing is erased, and `POST /api/players/restore` brings them back.
- On the hosted copy, whoever has an account and added themselves with the same `POST /api/players`.
  They are a row of `account_players` in the database, and only their own account reaches them (see "The hosted copy").

What anyone changes in the app about themselves is in `player.json` in their data directory, also for the usual player, and wins over the files in `.local`, which the app never writes.

`.local/players.json` at the top of the repository, or `CHESS_COACH_MORE_PLAYERS` with the same text, is the list:

```json
[{ "id": "friend", "username": "example_friend", "name": "Sam", "data": ".local/players/friend/data" }]
```

- `id` names their folder and database schema, so it must not change once they have saved work: small letters, digits and `_`.
- `data` is their data directory, with the layout of `engine/data`; without it, `players/<id>` in the usual one.
- `players.Choose` reads which player a request names and `config.playing_as` carries it in a context variable, which threads and tasks started by the request inherit.
  `config.username()`, `player_name()` and `data_dir()` read it, and through them everything else does, `state.connect()` included.
- With nobody chosen they are the usual player's, so the command line and the MCP server are about that player.
  On the hosted copy that is an error (`NobodyChosenError`), so a way in that forgets to choose shows nothing.
  Set `CHESS_COACH_PLAYER` to somebody's id to have a command be about them.
  A job's process gets it the same way.
- The opening book, the Lichess library and what the coach costs belong to everyone and stay in the usual data directory (`config.shared_dir()`, `state.common()`).
- A cache of anything read from a player's data must have the player in its key, such as the path of their database.
- `tests/test_apart.py` asks every address of the API for three players, in turn and at once, and looks for anything of one at another.
  A new address fails it until the test says whether it is about a player.
  `tests/test_nobody_else.py` does the same for the accounts of the hosted copy, with every address and every tool of the coach, and needs no list.

### A new player's first games

Adding an account starts the job `first` (`newcomer.py`).
It fetches their games from the day they chose (`since`), the newest 5,000 at the most, and analyses the newest one in full, then 39 more in parts of 3, 10, 10 and 16.
After each part the mistakes and puzzles are there.
For an account on the hosted copy the worker does the same parts (see "The hosted copy").
Nothing is done twice when it is stopped and started again.
The player's `time_class` becomes the kind they played most in their newest 100 games.

A game takes one worker about 80 seconds of processor time, so the first part takes as long as its longest game, and much longer when the computer is busy.

### Asking Chess.com and Lichess

`endpoints.py` makes every request, one at a time for this whole computer, with a `User-Agent` that names only the program.
After a `429` it leaves that site alone for a minute.
Work in the background waits, and somebody who is looking at the screen is told at once.
Chess.com's public interface cannot look a game up by its address, so `pasted.py` looks through the archive of a player who was in it.

### Pasted games

`pasted.py` reads a PGN or the address of a game, and keeps it in `<data>/raw/pasted.json`, in the shape that Chess.com gives.
A game of the player's own counts like any other.
A game that others played has `rules` `study` (`config.STUDY`) and the time class `other`, and every number leaves it out.

### How well somebody plays

`level.py` puts each player on one of five steps, from what they said or else from their rating, and `config.level()` gives it.
Whatever has to suit a player asks that and does not look at ratings itself.
The scale is in [docs/api.md](../docs/api.md), under `Level`.

## Progress

`progress.py` adds up what the player's own work comes to, for `GET /api/progress`.

- Games are compared in groups of 20, and a change is only called one when Student's t puts it outside what chance does 19 times in 20.
- A puzzle counts once, by its first attempt, and a rate needs 10 of them.
- A line of a lesson comes back after 1, 3, 7, 16, 35 and then every 75 days, one step for each day it went well.
- Days in a row count back from yesterday when there is nothing today yet.

## The path

`path.py` works out what the player could learn next and where they stand, for `GET /api/path` and the coach's tool `whats_next`.

- The steps of the five levels are in `path.json`: what each one teaches, and what it asks for.
- Only what the player did without help counts, and only a skipped step is stored.
  The rest is worked out from the attempts, the finished lessons, the games against Stockfish and the analysed games.
- Each mistake in the player's games belongs to one step, by `shows`: its theme first, and then its pattern.
  A new pattern in `classify.py` therefore needs a step at each level from `beginner` to `strong`, which `tests/test_path.py` checks.
- How many right answers a step takes is a judgement and was not measured.

## The hosted copy

[README.md](../README.md#put-a-private-copy-online) says how to set one up.
It is the same API with these switched on, and the local copy uses none of it.

| Variable | What it does |
|---|---|
| `CHESS_COACH_HOSTED=1` | Turns on the sign-in, fetches the published data, and leaves background jobs to the worker, or refuses them for the owner's players. The server does not start when a setting it needs is missing. |
| `CHESS_COACH_STATE=postgres` | Keeps the state in Postgres and not in `state.sqlite`. |
| `ALLOWED_EMAIL` | The owner's address. The players from the settings belong to the account that has proved it. |
| `CHESS_COACH_SIGN_UP` | Who may have an account: `open` is anyone, and `owner`, which holds unless it is set, is the owner alone. |
| `RESEND_API_KEY` | Sends the email with the code. |
| `CHESS_COACH_MAIL_FROM` | Who that email is from, such as `ChessBrain <code@chess.example.com>`. Without it, Resend's shared sender, which reaches only the address of the Resend account. |
| `CHESS_COACH_MAIL_REPLY_TO` | Where an answer to that email goes, which is how the privacy page says the owner can be reached. Everyone who asks for a code can see it. Without it an answer goes nowhere. |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | The project, and the key for its file storage. The codes in the database are hashed with that key too. |
| `SUPABASE_DB_HOST`, `SUPABASE_DB_PASSWORD` | The transaction pooler and the database password. |
| `CHESS_COACH_BUCKET` | The private storage bucket, `chess-coach` unless set. |
| `CHESS_COACH_DAILY_USD` | The most that the coach may cost in a day, for everyone together, 1 dollar unless set. |

`hosting/app.py` sets the first two, and `scripts/deploy.sh --settings` sends the others to the site, the last two only when they are set.

- **State** (`postgres.py`): the tables are in a schema of their own, `chess_coach`, and `chess_coach_<id>` for each further player, which Supabase's REST API does not serve, with row level security on and no policies.
  `migrate` brings a schema up to date on the first connection, by the same steps as `state.sqlite`, all that are missing in one transaction, under a lock of that schema's own.
  So new players do not hold up those who are here: while 20 came at once, somebody who was here waited 0.1 seconds at the most, and 8 seconds when all schemas had one lock.
  While a new version goes live the old one still runs on the same tables, so a step only adds.
  The daily spending limit is reserved before a model call and settled after it, under a lock, so it holds when several copies of the server run.
  Spending, accounts and the queue of work are in `chess_coach` for everyone.
- **Data** (`published.py`): each player has a folder in the bucket (`main/`, `<id>/`), and `shared/` has the opening book and the library.
  Each published file has a hash in its name, and the folder's `manifest.json` says which belong together.
  The server fetches them at the first signed-in request about a player, and looks for a newer manifest once a minute.
  `GET /api/health` alone fetches only `shared/`, unless the owner asks it for the counts.
  For the player of an account the database says which version is out (`work_queue.version`), so a new one is fetched at the next request.
  The player of an account who has nothing in the bucket gets `empty.duckdb`, which has every table and no rows, so every address answers and is empty.
  `scripts/deploy.sh` makes it with the code it sends, and on this computer it is made when it is first needed (`db.empty_db`).
  When the manifest of such a player is gone, what a server still has of them makes way for the same file.
- **The worker** (`worker.py`, `work_queue.py`): `chess-coach worker`, on a computer of the owner's, does the jobs of the accounts, one at a time and each in a process of its own.
  The line is the table `work`, with one row for each job, and `claim` alone decides who is next.
  A worker holds a job for a minute at a time and with a token, so one that died loses it and can write nothing any more.
  A part has to come to the same when it is done twice, because one that was cut short is done again.
  `published.publish_player` puts one player's files in their own folder of the bucket, and touches no other and not `shared/`.
  [docs/worker.md](../docs/worker.md) says how to run it.
- **The part of the library**: ratings 600 to 1900 for a player of about 1100, popularity 50 or more, and at most 300 puzzles for each theme per 100 rating points and 20 for each opening and side per 200 points.
  Brilliant moves are there for every rating, because the player picks the level: at most 60 of each kind per 100 points.
  `publish` prints what it kept and what it left out.
  With more than one player the ratings reach from the lowest one's range to the highest one's.
  While `CHESS_COACH_SIGN_UP` is `open`, the part has ratings 400 to 3400, which are all the levels of `training.LEVELS`, because anybody can come.
  It then has no more puzzles than the owner's players alone would get, a fifth of them for each level at most, and within a level every theme, opening and rating gives up the same share.
  `publish` has to see that setting, as it does with the `.env` of the site, and to run once more after the site is opened or closed.
- **Sign-in** (`codes.py`, `signin.py`): anyone who proves an email address with a code has an account, while `CHESS_COACH_SIGN_UP` is `open`.
  A code has 8 digits and works once, for 15 minutes and 5 tries, only in the browser that asked for it.
  The limits on codes and guesses, and the chance they leave a stranger, are at the top of `codes.py`.
  `mail.py` sends the email, and only when Resend has taken it does the code count.
- **Accounts** (`accounts_store.py`): `signin.Gate` finds out whose cookie a request has, and `players.find` looks only among the players of that account.
  For anybody else's the answer is the same `404` as for a player who does not exist, and nothing of theirs is fetched.
  Work outside a request has to say who it is for with `accounts_store.acting_as`, or it is an error.
  An account has one player and can link 2 names on Chess.com or Lichess in 30 days, and there can be 250 accounts besides the owner's, 30 new ones a day.
- **Going for good**: deleting an account or unlinking a name is written down in one step, and from then on nobody sees any of it.
  The files in the bucket, the player's schema and the rows follow, each in a step that can be done again.
  A request that was under way can make the schema again after that, and the computer that analyses games can send a file.
  So after each sign-in, and with each `accounts delete`, `accounts_store.finish` finishes what was cut short and clears away every schema and file of a player who is in no account.
  It knows them by their id, `acct_` and ten letters, which nobody else can have, so it never touches the players of the owner, whatever the settings say.
  Another copy of the program that runs at that moment can still have fetched files on its disk: no request reaches them, and they go with that copy.
- **The owner's commands** need the hosted copy's settings: `CHESS_COACH_STATE=postgres uv run --env-file ../.env chess-coach accounts list`.
- **What an instance remembers**: a conversation's current position and an unfinished lesson draft are held in memory, as they are locally, so they are lost when Vercel starts another instance.
- **A slow answer**: Vercel ends a request after 300 seconds, so an answer that is not done after 240 is given up (`HOSTED_SECONDS` in `coach/chat.py`).
  The stream then ends with an `error`, the answer is kept as failed, and the conversation is free for the next question.
- **What is sent to Vercel**: `scripts/deploy.sh` names every file.
  `hosting/pyproject.toml` lists the packages, which leaves out the pipeline's and the Claude SDK; `tests/test_light.py` checks that the server starts without them.
  `hosting/trim.py` compresses Node, which Stockfish needs, to stay under Vercel's size limit.

### What an account may use

Anyone can open an account on the hosted copy, and all of them share one small database, one budget for the coach and one server.
So whatever an account uses has a ceiling, and the owner, whose players have none of these, always keeps a part.
The numbers are in `ceilings.py`, and that of the database is `MOST_KEPT_BYTES` in `state.py`.

| | One account | All accounts but the owner's together |
|---|---|---|
| The database | 20 MB for each player | - |
| The coach, a day | 3 cents | 10 cents, and never more than 40% of `CHESS_COACH_DAILY_USD` |
| The coach, 30 days | 20 cents | 1.50 dollars |
| Stockfish, a day | 60 seconds | 200 seconds, and 300 with the owner |

- A day begins at midnight UTC, and 30 days are today and the 29 before it.
- What is used is counted for the account and not for the player, so another player does not start it again.
  The amounts stay when an account is deleted, without anything that says whose they were, so that the ceilings for everyone hold.
- Money is set aside before a call and put right after it, under a lock, so calls made at the same moment cannot pass a ceiling together.
- Stockfish is counted after each search, so the searches that are under way when a ceiling is reached go over it by their own length.
- The lines of a PGN that the coach writes (`coach/pgn.py`) share 15 seconds of Stockfish, a quarter of what an account has for a day, and 30 on the owner's computer.
  A line that Stockfish did not get to ends where it stands and claims no chance, and the coach is told so.
- When a ceiling is reached, the answer says what rests, for whom and until when, and `retry_at` has the time.
  Reviews, puzzles and what Stockfish has found before need no search and go on.
- What a player keeps is measured by the values in the tables, with 200 bytes more for each row.
  For 40,000 attempts and for 20 MB of threads that took 12 and 0.4 milliseconds.

**How the seconds were chosen.**
Vercel's free plan gives the site 4 processor hours a month, which is 480 seconds a day, for Python and Stockfish together.
One visit was measured five times, with a different game each time, in the real app with the real Stockfish and a stand-in for the model.
It opened the page and one review, tried three other moves in it, made ten puzzles and got four moves in them wrong, asked the coach four questions, took one lesson about an opening and asked why one sacrifice works.

| Visit | Searches | Stockfish, by the clock | Stockfish, processor | Python, processor |
|---|---|---|---|---|
| 1 | 29 | 15.2 s | 12.0 s | 7.4 s |
| 2 | 20 | 12.7 s | 9.8 s | 7.9 s |
| 3 | 48 | 21.9 s | 17.3 s | 9.6 s |
| 4 | 48 | 22.4 s | 16.9 s | 9.2 s |
| 5 | 20 | 11.4 s | 9.9 s | 7.5 s |

So a visit took 11 to 22 seconds of Stockfish by the clock, which is what is counted, and 7 to 10 of Python.
The rest of an opening lesson, which is worked out while the player is in it, took up to 7 of those seconds, with 35 searches.
300 seconds of Stockfish leave Python 180 of the 480.
Of them 200 are for everyone but the owner, which is about 9 to 17 such visits a day, and 60 for one account, which is about 3 to 5.

This was a laptop that was busy with other work, and five visits are few.
How fast Vercel's processor is was not measured: on one half as fast, an account has two visits a day and not four.
