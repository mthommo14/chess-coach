# Chess Coach API contract

This is the interface between the backend (`engine/`) and the app (`app/`), on the phone and on the web.
Both sides are built against this file.
If either side needs a change, change this file in the same commit and say so in the report: the other side depends on it.

[`shared.json`](shared.json), beside this file, lists what both sides must name alike: the pages of the library with their names and what else a button of the coach can open (`windows`), the labels of a move from the best to the worst, every tool of the coach with its label, the ten steps of Stockfish, and the four numbers that a beginner's step plays by.
Two of the labels, `Great` and `Miss`, are only in the review of a game that is `labelled_by` the `rules` ([GameReview](#gamereview)).
Neither side reads it when it runs.
A test on each side holds its own values against it (`engine/tests/test_about_the_app.py`, and `reviewModel.test.ts`, `coach/messages.test.ts`, `served.test.ts` and `shell/places.test.ts` under `app/src/features/desktop/`), so a change to one of them changes the list and the other side in the same commit.

## Transport

- The backend listens on `127.0.0.1:8000` only.
- When the web app has been built, the backend also serves it at `/`, so the page and the API share one address.
- The phone never talks to port 8000 directly.
  The Expo dev server proxies every path under `/api` to the backend, so the phone uses one origin for the app bundle and the API.
- All request and response bodies are JSON (`application/json`), UTF-8, except the chat stream.
- Timestamps are ISO 8601 in UTC, for example `2026-12-20T03:15:00Z`.
  The app shows them in the `time_zone` of the player it is about (`players` in `GET /api/health`), which is Perth's (AWST) unless set.
- Moves are always given as `{ "uci": "e2e4", "san": "e4" }`.
  UCI promotion moves carry the piece letter, for example `e7e8q`.
- What Stockfish thinks of a position is given in centipawns and from White's side (`eval_cp`), and a mate as 10000 less the distance: `9998` is mate in 2 for White.
  Nobody has to read it like that: the app and the coach say it as a chance to win in percent, and always whose it is ("62% for White", "you have 62%").
  White's is `100 / (1 + exp(-0.00368208 * eval_cp))`, rounded, and Black's is the rest of 100.
  Only a mate is 100 and 0, everything else stays between 1 and 99, and a game begins at 50 and 50 whatever the first move is worth.
  The formula comes from games of strong players on Lichess, and half of the draws count for each side.
- Every answer, except one to a request that broke the server (`500`), has the header `X-Chess-Build`, a short text that changes when the server's code or the page it serves does, and `GET /api/health` has the same in `build`.
  The app remembers the first one it gets after the page was loaded, and compares it with that of every later answer, whatever the status.
  When it is another one, the app says once "ChessBrain was updated" and offers to load the page again, because from then on the page and the server may mean different things.
  It means nothing else: there is no newer or older one, and an answer without the header, for example from the dev server's proxy, says nothing.

## Who may ask

On the player's own computer nobody signs in, so the server looks at where a request comes from.

- Only `localhost` and `127.0.0.1` are names it answers to, on any port.
  Any other `Host` gets `403` with `bad_request`, for the page as well.
- What a browser says was asked by another website, or by a page on another port of this computer, gets the same `403` under `/api`.
  It goes by `Sec-Fetch-Site`, and by `Origin` from a browser that does not send that.
  A program that sends neither, such as the phone app or `curl`, is let in.
- Something that stands in between, such as the Expo dev server, sends its own `Host` and puts the one it was asked for in `X-Forwarded-Host`.
  That one must be `localhost`, `127.0.0.1`, an IP address, or a name the owner gave the backend in `CHESS_COACH_ALLOWED_HOSTS`, for a tunnel.
  Any other gets the same `403`, whatever is asked for.
- The hosted copy does none of this, because its sign-in decides.

## Auth

- If the backend is started with the environment variable `CHESS_COACH_TOKEN` set, every `/api` request must send `Authorization: Bearer <token>`.
  A missing or wrong token gets `401` with the error body below.
- If the variable is unset, no auth is required.
- On the hosted copy (`CHESS_COACH_HOSTED=1`) everyone has an account of their own, and signs in with a code that is sent to their email address.
  Signing up and signing in are the same thing: the first right code makes the account.
  Every address under `/api` answers `401` with `unauthorized` until the browser has signed in, except `GET /api/health` and the `sign-in` endpoints below.
  The session is a cookie that scripts cannot read, so the app sends nothing itself; it lasts 30 days from the code, however often it is used.
  It holds in the one browser that entered the code.
  A `401` while the app is in use means the session is over: the app shows its sign-in screen.
- The owner is the account that has proved the address in `ALLOWED_EMAIL`.
  The usual player and those from the settings belong to it; nobody else can reach them.
- `CHESS_COACH_SIGN_UP` says who may have an account: `open` is anyone, and `owner`, which holds unless it is set, is the owner alone.
  When a site that was open is closed, the sessions of everyone else are over until it is open again, and nothing of theirs is lost.
- The app reads the token from `EXPO_PUBLIC_CHESS_COACH_TOKEN`.

## Whose games

One server can hold the games of more than one player, and every request is about one of them.
The header `X-Chess-Player` names one by the `id` from `players` in `GET /api/health`.
Without the header, or with `main`, a request is about the usual player.
An id that nobody has gets `404` with `not_found`.

- Each player has their own games, profile, puzzle sets, attempts, chats, lessons, notes and practice games.
  An id from one player's data means nothing in a request about another.
- The Lichess library, the opening book and the coach's daily spending limit are shared.
  With more than one player, what is spent on one of them can be at most 60% of the limit, so that nobody's day is used up by another.
  On the hosted copy an account that is not the owner's has a limit of its own, for a day and for 30 days, and all of those together have one that leaves the owner's part.
- On the hosted copy a request can only be about a player of the account that is signed in.
  An id that belongs to somebody else gets the same `404` as one that nobody has, and so does `main`, or no header, from anyone but the owner.
  An account has one player, and none before it has answered the first visit.
- `GET /api/health`, `GET /api/steps`, `/api/account`, everything under `/api/players`, the `sign-in` endpoints and `POST /api/sign-out` are not about a player, and ignore the header.
  `/api/player`, without the s, is about the one the header names.
- A new installation has nobody: `players` is empty, a request about a player gets `404` with `not_found`, and the app shows its first visit.
  The usual player is only there when they are set up in `.local/player.json` or the environment.
  When `main` is not in the list, the app names the player it shows in every request.
- The app keeps the choice in the browser and sends the header with every request.
  Changing it loads the page again, and what the app keeps in the browser is kept for each player apart.
  When somebody signs in, the app forgets what the browser has kept about players who are not in `players`.

## Errors

Every non-2xx response has this body:

```json
{ "error": { "code": "not_found", "message": "Puzzle set 42 does not exist." } }
```

`code` is one of `unauthorized`, `not_found`, `bad_request`, `expired`, `conflict`, `moved_on`, `too_many`, `closed`, `full`, `unavailable`, `internal`.
`message` is a full sentence that is safe to show to the user.
Where waiting helps, as with `too_many`, the error also has `retry_at`, the time from which it is worth trying again.
The `message` then says why, and may end with a sentence that says when ("Try again in 40 minutes.").
The app puts the time of `retry_at` by the reader's own clock in the place of such a sentence, or after a message without one, so that it stays true while the page is open.
The app also reads the `Date` of every answer, so that a phone whose clock is wrong still counts down to the right moment.

- What a player keeps on the hosted copy has a ceiling of 20 MB.
  Above it, what would add to it gets `413` with `full`, and everything that is there can still be read, changed to something shorter and deleted.
  A question to the coach adds to it too, so `POST /api/chat` answers `413` before it begins; an answer that has begun is kept.
- Invalid input (wrong types, missing fields, values out of range, a body that is not JSON) get `400` with `bad_request`, and a method that is not allowed gets `405` with `bad_request`.
- A request from another website gets `403` with `bad_request` (see [Who may ask](#who-may-ask)).
- When the pipeline's database is missing or being swapped, endpoints that need it get `503` with `unavailable`.
- When Stockfish hangs or stops it is started again and the search repeated; if that fails too, the answer is `503` with `unavailable`.
- On the hosted copy Stockfish may search only so long a day, for one account and for everyone together (`engine/README.md` says how long).
  After that a search gets `503` with `unavailable` and `retry_at`, and the message says that Stockfish rests and until when.
  What it found before is still answered, and so is everything that needs no search.
- On the hosted copy the same `503` means the data or the saved work could not be fetched from Supabase, or that its storage did not answer when something had to be deleted there.
  What was asked is not done then: nobody is added or linked, and the same request can be sent again.
- When the backend cannot be reached, the dev server's `/api` proxy answers `502` with `unavailable`.

## Types

### Move

```json
{ "uci": "g1f3", "san": "Nf3" }
```

### Picture

The position that stands for a row in a list, for a small picture beside it.
It is always in the field `board`, and `null` when there is none.

```json
{
  "fen": "r1bq1rk1/pp2ppbp/2Np1np1/8/4P3/2N1BP2/PPPQ2PP/R3KB1R b KQ - 0 9",
  "orientation": "white",
  "last_move": { "uci": "d4c6", "san": "Nxc6" }
}
```

- `last_move` is the move that led to `fen`, so it has been played there already, and it can be `null`.
- `orientation` is the side it is seen from: the player's own, and White's where they have none.
- `GET /api/chats`, `GameSummary`, `LessonSummary`, `WalkSummary`, `NoteSummary`, the list of AI games, and `mistakes` and `beginnings` in `GET /api/progress` have one.

### Player

```json
{
  "id": "main",
  "site": "chess.com",
  "username": "example_player",
  "name": "Alex",
  "time_zone": "Australia/Perth",
  "time_class": "rapid",
  "since": null,
  "added_here": false
}
```

- `site` is `chess.com`, `lichess`, or `null` for someone who plays without an account, whose `username` is `""`.
- `name` is what the coach calls them, or `null`, and then the coach uses no name.
  Someone who pressed "Just let me play" has neither a name nor an account until they give one; the app may call them what it likes on the screen, but does not send that as their name.
- `time_class` is `rapid`, `blitz`, `bullet` or `daily`: the kind of game their numbers are about.
  It is what they play most when they are added, and `rapid` for the usual player.
  Where this file says rapid games about the profile, the progress, the strength and the games that wait, it means games of this kind.
- `since` is the day from which their games are brought in, such as `2026-09-27`, in their own time zone.
  The earliest is `2007-01-01`: before that day neither Chess.com nor Lichess has games.
  It is `null` for a player from the settings and for one without an account.
- `added_here` is `true` for a player who was added in the app, and only they can be removed there.
  On the hosted copy it also says that their games are fetched and analysed for them: for a player from the settings that is done on the owner's computer, and the app hides those buttons.

### Level

How well a player plays, for everything that has to suit them: how the coach explains, how hard the puzzles are, and which step of Stockfish to offer.

```json
{ "name": "club", "source": "rating", "rating": 1134, "by_rating": "club" }
```

| `name` | Who | Rapid rating on Chess.com |
|---|---|---|
| `new` | Has never played, or is learning how the pieces move | only when they say so |
| `beginner` | Knows the rules | under 1000 |
| `club` | Plays regularly | 1000 to 1599 |
| `strong` | A strong club or tournament player | 1600 to 2199 |
| `master` | A titled player or as good as one | 2200 and over |

- `source` is `said` (the player chose it or said a rating), `rating` (from their account) or `unknown` (neither, and then the level is `beginner`).
- `rating` is a whole number to work with, on Chess.com's rapid scale, and always there.
  It is their own rating when that is inside the level, the nearest end of the level when they said a level their rating is outside of, and otherwise 400, 800, 1300, 1850 or 2350.
  Show it only when `source` is `rating`.
- A level the player chose always wins.
  A rating they told the coach ("I'm 2100") is used for all of this until 20 rated games of theirs are here, and then the account's own rating is the better measure.
  Choosing a level in the app takes back a rating that does not fit it.
- `by_rating` is the level their account's rating would give, or `null`.
- A rating from Lichess counts as 250 points less, because ratings there run higher.
  That is a rough figure from what players of both report, so it can be a level out near an edge.
- In the engine it is `config.level()`, which every module uses instead of looking at ratings itself.

### PlayerDetails

A `Player` plus:

```json
{
  "level": Level,
  "rating": { "site": "chess.com", "time_class": "rapid", "value": 1134 },
  "games": 3590,
  "analysed_games": 230,
  "fetched_at": "2026-12-20T03:15:00Z",
  "saved": { "puzzle_sets": 14, "attempts": 120, "chats": 9, "lessons": 3, "notes": 6 },
  "job": null
}
```

- `rating` is their newest rating of their `time_class`, or of another kind when they have none in it, or `null`.
- `games` and `analysed_games` count every standard game that is here.
- `saved` is what would go with the player when they are removed, for the warning.
- `job` is their `first` or `refresh` job that is queued or running, or `null`.

### Puzzle

```json
{
  "id": "mine:143211223344:37:missed_chance",
  "source": "mine",
  "kind": "tactic",
  "flavour": "missed_chance",
  "fen": "r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R w KQ - 0 9",
  "orientation": "white",
  "lead_in": { "uci": "h6g7", "san": "Bg7" },
  "fen_before_lead_in": "r1bq1rk1/pp2pp1p/2np1npb/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R b KQ - 0 8",
  "game_so_far": { "start_fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "moves": ["e2e4", "c7c5", "..."] },
  "solution": [
    { "uci": "d4c6", "san": "Nxc6" },
    { "uci": "b7c6", "san": "bxc6" },
    { "uci": "e3h6", "san": "Bh6" }
  ],
  "acceptable": [],
  "played": { "uci": "e1c1", "san": "O-O-O", "loss": 0.14 },
  "refutation": [],
  "themes": ["fork", "middlegame", "short"],
  "rating": null,
  "opening": "Sicilian Defense Dragon Variation",
  "phase": "middlegame",
  "cluster": { "id": 3, "title": "Missed captures when ahead" },
  "game": {
    "id": "143211223344",
    "url": "https://www.chess.com/game/live/143211223344",
    "ended_at": "2026-11-12T10:41:00Z",
    "opponent": "someone",
    "opponent_rating": 1150,
    "my_color": "white",
    "move_no": 9
  },
  "brilliant": null,
  "explanation": "After 8...Bg7, 9.Nxc6 wins. The idea is a fork. The engine goes on 9...bxc6 10.Bh6. You played 9.O-O-O, and the game was about level."
}
```

Field rules:

- `id` is globally unique and stable across pipeline re-runs.
  `mine:<game_id>:<ply>:<flavour>` for puzzles from the player's games, `lichess:<PuzzleId>` for library puzzles.
- `source` is `mine` or `lichess`.
- `kind` decides how the app grades a move:
  - `tactic`: the solver must play `solution[0]`, the app then plays `solution[1]` for the opponent, and so on.
    `solution` always has odd length and starts and ends with a solver move.
    A solver move that differs from the expected one is still correct if it delivers checkmate.
  - `safe_move`: one move only.
    The move is correct if its `uci` is in `acceptable`.
    `solution` is empty for this kind.
    The app asks for the best move, or for one of the best moves when `acceptable` has more than one, because only moves close to the best count.
- `flavour` is `missed_chance` (the opponent erred and the player missed the punishment, solved as himself), `refute_mine` (the player erred, solved from the opponent's side to see the tactic he walked into), `safe_move` (the position before his error, find the best move or one close to it), or `library` (a Lichess puzzle).
- `fen` is the position shown to the solver, with the solver to move.
- `orientation` is the solver's colour, `white` or `black`, and matches the side to move in `fen`.
- `lead_in` is the move that produced `fen`, and `fen_before_lead_in` is the position before it.
  The app animates the lead-in so the solver sees what just happened.
  Both are `null` when unknown.
- `game_so_far` is how that position came about: the moves of the player's own game from its first one up to `fen_before_lead_in`, in UCI.
  The app lets the solver step back through them.
  What was played afterwards is not in it, because that can be the answer.
  It is `null` for a library puzzle, and for one whose game is not known from its first move to that very position.
  Only `GET /api/puzzle-sets/{id}` and `POST /api/puzzle-sets/{id}/more` give it.
- `acceptable` lists every accepted first move for `safe_move` puzzles as `{ "uci", "san", "win" }`, where `win` is the mover's win chance from 0 to 100 after that move at depth 18.
  A move is accepted when the engine puts it within 5 points of win chance of the best; `engine/README.md` gives the full rule.
  It is sorted best first and is empty for `tactic`.
- `played` is what the player played in the game at this position, with `loss` as expected points lost from 0 to 1.
  It is `null` for `library` puzzles and for `refute_mine`, where the solver is the opponent.
- `refutation` is the engine line that punishes `played`, starting with the opponent's reply.
  It is filled for `safe_move` and empty otherwise.
- `themes` uses Lichess theme names, for example `fork`, `pin`, `hangingPiece`, `mateIn2`, `endgame`.
  `mateIn5` is a mate in five moves or more: how many it takes is counted along `solution`.
- `rating` is the Lichess puzzle rating for `library` puzzles and `null` for `mine`.
- `opening` is a readable opening name or `null`.
- `phase` is `opening`, `middlegame`, or `endgame`.
- `cluster` is the error cluster this puzzle belongs to, or `null`.
- `game` is filled for `mine` and `null` for `library`.
  Its `url` is `null` for a pasted game that has no address, and its `opponent_rating` is `null` when a pasted game does not say it.
  The app then shows no link to the game and no rating.
- `brilliant` is a `Brilliant` when the answer is a brilliant move, and `null` otherwise.
  It gives the answer away, so the app shows it only after the puzzle is finished.
- `explanation` is a few short sentences built from engine output, never written by a language model at request time.
  For a player of the level `strong` or `master` that of a library puzzle also names the quiet moves that are the only ones to win: "39...Kg6 and 40...Kf6 are the only moves that win."
  For a tactic it says what the first move achieves, the idea when the themes name one, the engine's line after the solution, and for his own games what he played and how the game stood after it.
  For a `safe_move` puzzle it names the best move and how many moves count, the engine's line after the best move, and what his move did.
  It does not repeat the solution, the accepted moves or the rating, which the app shows next to it.
  The app shows it only after the puzzle is finished.

### Brilliant

What makes a move brilliant, by our own rule.
It is a rule of this app: no other site's exact rule is public, so never say that a move would be called brilliant elsewhere.

```json
{
  "kind": "queen",
  "title": "Queen sacrifice",
  "gives": "queen",
  "square": "d1",
  "cost": 7,
  "score": 28,
  "reasons": ["It gives no check.", "The piece that can be taken is not the one that moves.", "At first sight it just loses the queen."]
}
```

A move is brilliant when all of this is true:

1. It gives something up: if the other side takes a piece, they come out at least 2 points of material ahead, after everything that can be taken in return.
   A pawn is 1 point, a knight or bishop 3, a rook 5 and a queen 9.
   Taking back a piece that they have just taken is the other half of a trade, and does not count as winning one.
   What they won by taking first, such as a rook for a bishop, was lost before the move and is not counted against it.
2. It is a choice: not the answer to a check, and another legal move would have cost no more than a pawn, or at least 2 points less.
   When the move takes back, a move that does not is already behind by the piece it leaves.
3. It is clearly the best move: it is within 2 points of win chance of Stockfish's choice, and the best other move is at least 5 points worse, which makes every other move an inaccuracy or worse.
4. It is sound: the side that plays it has a win chance of 50 or more against the best defence.
5. The game was not won anyway: the best other move leaves a win chance under 85.

A pawn that becomes a rook, bishop or knight where a queen would be worse passes the first two by passing up the queen.

| `kind`, the first that fits | `title` | What it is |
|---|---|---|
| `underpromotion` | Underpromotion | A pawn becomes something less than a queen |
| `queen` | Queen sacrifice | The queen can be taken |
| `left` | Piece left hanging | The piece that can be taken is not the one that moved |
| `exchange` | Exchange sacrifice | A rook takes a knight or a bishop and can be taken |
| `check` | Sacrifice with check | The piece that moved gives check and can be taken |
| `capture` | Sacrifice by capture | The piece that moved took something worth less than itself |
| `quiet` | Quiet sacrifice | The piece that moved gives no check, takes nothing, and can be taken |

- `gives` is the piece that can be taken, or `null` for an underpromotion that gives nothing up, and `square` is where it stands after the move.
- `cost` is how many points the other side is ahead if they take it.
- `score` is how hard the move is to see, from 0 to 100, from what makes puzzles of this kind hard for the people who solved them on Lichess.
  It says nothing about how hard the rest of the puzzle is: that is the puzzle's `rating`.
- `reasons` are one to four short sentences on what makes it hard to see.

### BrilliantMove

A brilliant move from one of the player's own games: one that they played, or one that they missed.

```json
{
  "game": {
    "id": "143211223344",
    "url": "https://www.chess.com/game/live/143211223344",
    "ended_at": "2026-11-12T10:41:00Z",
    "opponent": "someone",
    "opponent_rating": 1150,
    "my_color": "white",
    "move_no": 5
  },
  "ply": 9,
  "fen": "rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5",
  "lead_in": { "uci": "g7g6", "san": "g6" },
  "fen_before_lead_in": "rn1qkbnr/ppp2ppp/3p4/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 3 4",
  "uci": "f3e5",
  "san": "Nxe5",
  "found": true,
  "played": { "uci": "f3e5", "san": "Nxe5" },
  "win_after": 69.1,
  "win_otherwise": 59.5,
  "brilliant": Brilliant,
  "puzzle_id": null
}
```

- `uci` and `san` are the brilliant move, `fen` is the position before it, and `played` is what the player played there.
- `lead_in` and `fen_before_lead_in` are the move before it and the position before that, as on a `Puzzle`.
- `win_after` is their win chance after the brilliant move, and `win_otherwise` after the best other move, both at depth 18.
- `puzzle_id` is their own puzzle that asks for this move, or `null`.

### PuzzleSetSummary

```json
{
  "id": "set_01JFZ3M0XK",
  "title": "Knight forks you missed",
  "rationale": "Your biggest cluster is missed forks in the middlegame, so this set mixes 4 from your own games with 6 library puzzles at your level.",
  "created_at": "2026-12-20T03:15:00Z",
  "count": 10,
  "mine": 4,
  "attempted": 3,
  "solved_first_try": 2,
  "good": 1,
  "first_fen": "3r2k1/rb3p2/p3p1p1/1p2P2q/1P4N1/P2B1P1Q/7P/3R1K2 w - - 1 35",
  "orientation": "white",
  "endless": false
}
```

- `endless` is `true` for practice that gets its next puzzle from `POST /api/puzzle-sets/{id}/more`; `count` is then how many there have been so far.
- `mine` is how many of the set's puzzles come from the player's own games.
- `attempted` is how many of the set's puzzles have at least one recorded attempt in the set, so it never exceeds `count`.
- `first_fen` and `orientation` are those of the set's first puzzle, for a small board beside it, and `null` for a set without puzzles.
- `solved_first_try` is how many of the set's puzzles were solved first try on their first recorded attempt in the set.
- `good` is how many of them ended with a good move that is not the answer on their first recorded attempt in the set.
  They are neither right nor wrong, and the app says so where it counts the set.
- Playing a set again records more attempts but changes none of these numbers; the app tracks a replay on the device.

### PuzzleSet

A `PuzzleSetSummary` plus `"puzzles": [Puzzle, ...]` in the order they should be played.

### Cluster

```json
{
  "id": 3,
  "title": "Missed captures when ahead",
  "summary": "When you are already winning you often miss a free capture and play a quiet move.",
  "advice": "Before each move, list every capture you have.",
  "events": 61,
  "games": 38,
  "share_of_loss": 0.17,
  "top_features": [
    { "feature": "best_move_is_capture", "share": 0.82, "lift": 2.4 }
  ],
  "puzzle_count": 44
}
```

- `events` is how many error events are in the cluster and `games` is how many distinct games they come from.
- `share_of_loss` is the cluster's share of all expected points lost across error events, from 0 to 1.
- `top_features` lists the features most over-represented in the cluster.
  `share` is the fraction of the cluster's events with the feature and `lift` is that share divided by the share across all events.
- `puzzle_count` is how many `mine` puzzles belong to the cluster.

### BoardEvent

Something the coach put on the Practice board, sent as the chat event `board`.

```json
{
  "id": "board_01JFZ3M0XKQ7R2W9C4T6YB8N1D",
  "kind": "find_move",
  "fen": "r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R w KQ - 0 9",
  "orientation": "white",
  "caption": "From your game against someone, move 9.",
  "arrows": [],
  "highlights": [],
  "moves": [],
  "prompt": "Find the move that wins material.",
  "answers": [{ "uci": "d4c6", "san": "Nxc6", "win": 81.2 }],
  "answer_kind": "best",
  "point": null,
  "place": "over",
  "lead": null,
  "walk": null
}
```

- `id` is unique; the app sends it back in `BoardState.event_id` while the board shows this event.
- `kind` is `position` (a position to look at), `line` (a line played move by move from `fen`) or `find_move` (a move for the player to find in `fen`).
- `fen` is the starting position and `orientation` the side it is viewed from, `white` or `black`.
- `caption` is one line, at most 120 characters, written by the coach.
- `arrows` is a list of `{ "from": "e2", "to": "e4", "tone": "good" }`, where `tone` is `good`, `bad` or `neutral`.
  `highlights` is a list of squares to tint, such as `"d4"`.
  Both belong to the starting position and are empty when not used.
- `moves` is filled for `line` only: the line from `fen`, 1 to 16 moves, each `{ "uci", "san", "note" }` with `note` a short comment on that move or `null`.
- `point` is filled for a `line` from `explain_move` that wins or loses something: how many of its moves it takes to show that.
  The app plays that far and stops, and the player can step on to the rest; `null` means play the whole line.
- `prompt`, `answers` and `answer_kind` are filled for `find_move` only, and are `null`, empty and `null` otherwise.
  For a step of a lesson on the board `answers` is empty too: `POST /api/walks/{id}/try` judges the move.
  - `prompt` is one line from the coach saying what to look for; the app puts the side to move before it.
  - `answers` lists every accepted move, best first, as `{ "uci", "san", "win" }` with `win` the mover's win chance from 0 to 100 after the move.
    They come from Stockfish by the puzzle rules, never from the coach.
  - `answer_kind` is `best` when one move is clearly best at depth 18: Stockfish puts it at +2.00 or a forced mate and at least 35 points of win chance above the second-best move.
    When the best move mates in one, every mating move is an answer.
    Otherwise it is `safe`: every move within 5 points of win chance of the best at depth 18, and the coach is refused if more than a quarter of the legal moves count.
    So the coach is not kept waiting, each of these searches stops at depth 18 or after 8 seconds, whichever comes first.
    A position taken from a puzzle uses that puzzle's own answers: the first solution move of a tactic, or its accepted moves.
  - A move is a right answer exactly when its `uci` is in `answers`.
- `place` is where it goes:
  - `over`: laid over what the player has on the board, which comes back when they close it.
  - `here`: on the player's own board, because they asked for it ("play e4 for me", "set that up").
    A `position` replaces what is on the board; the `moves` of a `line` are played on it as the coach's own moves, from `fen`, which is the position on the board.
    The player goes on from the end, and one undo takes all of it back.
    It needs no other permission: the coach may use it only for what the player asked.
  - `second`: on a second board beside the one they are at, named by `caption`, so that both stay.
- `lead` is `null` or, for a `find_move`, the moves that led to the question: `{ "fen": "...", "moves": [{ "uci", "san", "note" }] }`.
  They start from `lead.fen` and end in the event's own `fen`.
  The app plays them first, then asks.
- `walk` is `null` or, for a step of a lesson on the board, `{ "id", "title", "how", "part", "part_name", "step", "steps", "status" }`, as in [`Walk`](#walk).
  The app then shows where the player is in the lesson, with Back and Next, and asks `/api/walks` for the other steps.
- Before sending, the backend checks the coach's input with the chess rules and Stockfish.
  The position must be legal, and must come from the player's games, a puzzle, the board he sent, a position or a game pasted in the chat, or a Stockfish line or earlier board event in the same conversation; every move must be legal.
  Anything else is refused, and the coach sees why.

### Choices

Answers the player can press instead of typing them.

```json
{
  "prompt": "How would you like it?",
  "options": [
    { "label": "Walk through it together", "message": "Walk me through it together.", "do": { "tool": "teach", "args": {} } },
    { "label": "Let me play the moves", "message": "Let me play the moves.", "do": { "tool": "teach", "args": {} } },
    { "label": "Play it for me", "message": "Play it for me.", "do": { "tool": "teach", "args": {} } }
  ]
}
```

- `prompt` is the question, or `null` when the coach's words ask it already.
- There are 1 to 5 options.
  `label` goes on the button.
  One of the coach's is at most 40 characters; "Next step: " with the title of a step, which the server puts under a lesson, can be longer.
- Pressing one sends its `message` with `POST /api/chat`, exactly as if the player had typed it, and it stands in the conversation as theirs.
- `do` is `null` or what the server does for it.
  The app does not read it or send it back: the server looks the message up in its own record of the conversation, or in the lesson or puzzle on the board, and then answers at once, without the model.
- `open` is only there when the answer is a place of the app, and then pressing it goes there and sends nothing: "Add your account" opens the player's own page.
  It is one of the pages `you`, `play`, `games`, `puzzles`, `lessons`, `ai`, `encyclopedia` and `progress`, or something on the page of Play: `new_game`, `game_for_two` (a new game with two people here chosen, from the position on the board when it was set up) or `set_up`.
  The words and the buttons stay, because the player may come back to them.
- Choices belong to the newest words of the coach.
  Once the player has said or pressed something, the app takes the buttons away and leaves the words.
  Typing something else is always possible.
- When an answer of the coach brings no choices, the server adds what fits, without the model: the lesson on the note it used, or the position before the mistake it explained, to play on from.
  There are none while a lesson, a puzzle, a move that is asked for or a game that is going on is on the board.

### Walk

A lesson on the board, one step at a time: an opening, a teaching note or any line.
The steps, their moves and their words are worked out by the server from the opening book, the notes and Stockfish, so a step is there at once and is right whatever the coach says about it.

```json
{
  "id": "walk_01JFZ3M0XKQ7R2W9C4T6YB8N1D",
  "title": "The Alien Gambit",
  "opening": { "name": "Caro-Kann Defense: Alien Gambit", "eco": "B15" },
  "note": null,
  "side": "white",
  "how": "together",
  "parts": [
    { "id": "moves", "name": "The moves", "steps": 6, "done": false },
    { "id": "next", "name": "What comes next", "steps": null, "done": false }
  ],
  "part": "moves",
  "step": 5,
  "steps": 6,
  "status": "going",
  "says": "Black asks the knight to leave. It does not have to. What does it take?",
  "board": BoardEvent,
  "choices": null,
  "updated_at": "2026-12-23T03:15:00Z"
}
```

- `title` is what the lesson is called in the app, `opening` is set for an opening and `note` is the id of the teaching note it came from; both can be `null`.
- `side` is the side the player has, and the one the board is seen from.
- `how` is how they take it, and it can be changed at any step:
  - `together`: the coach plays the moves, one idea at a time, and stops where the player should find one.
  - `you_play`: the player plays every move of their side and the coach answers.
  - `watch`: the coach plays everything and asks nothing.
    The app goes on to the next step by itself once the moves are played and the words can have been read, until the player presses Pause, touches the board or types.
- `parts` are the chapters, in order.
  A part's `steps` is `null` until it is worked out, which happens while the player is in the part before it.
  Then an opening with two answers worth knowing also gets a part `other`, "Another answer", and one with a trap worth knowing a part `trap`, "A trap".
  They are not in the list before, because not every opening has them.
- `part`, `step` (from 1) and `steps` say where they are.
- `status` is `going`, `paused` (the player asked for a pause), `part_done` (at the last step of a part, and done with it) or `done` (every part is).
- `says` is what the coach says at this step, one or two short sentences that suit the player's level.
  When the step came from `/api/walks`, the app adds it to the conversation as the coach's words.
  In the chat stream the same words come as text, and the app does not add them again.
- `board` is the step on the board: a `line` that plays itself, a `find_move` to answer or a `position`, always with `place` `over` or `second` and with its `walk`.
- `choices` is what can come next at the end of a part (the next part, puzzles on it, a game from here), and `null` before that.
  Once the whole lesson is done they begin with what the player's [path](#get-apipath) goes on with when a step of it has this lesson: "Next: 8 puzzles, Sacrifice" for the same step, else "Next step: ...".
  An opening then offers "Practise its lines from memory", which opens the lines that were made for it, or asks the coach to make them, and a tactic or a mate offers puzzles on it.
- The place is kept by the server.
  Whatever the coach shows in between (an answer to "what if they play d5?") goes over the step, and the app keeps the way back to the lesson on show; `GET /api/walks/{id}` gives the step again.

### PlayStart

The coach has set up a game against Stockfish for the player: the data of the chat event `play`.

```json
{
  "id": "sim_01JFZ3M0XK",
  "title": "Win the rook endgame",
  "fen": "3K4/3P1k2/8/8/8/8/2r5/4R3 w - - 0 1",
  "color": "white",
  "level": 3,
  "goal": "win",
  "place": "here",
  "clock": { "minutes": 30, "seconds": 10 }
}
```

- `id` names this game for the coach.
- The app puts `fen` on the board, gives the player `color`, and lets Stockfish play the other side at step `level`, which is 1 to 10, from someone's first games to all Stockfish has.
  Steps 1 to 3 make a beginner's mistakes on purpose, and the others only look less far; `engine/src/chess_coach/steps.py` says how.
  They are steps in strength, not ratings, and the app must not show a rating for them.
  Stockfish moves first when it is its turn.
- `goal` is `win` or `draw` when the position was chosen for that, checked with Stockfish, `queen` for the game with pawns only, which the first to promote a pawn has won, and `null` for a plain game.
- `place` is `here` or `second`, as for a `BoardEvent`.
- `clock` is what each side has, with the seconds that every move adds, or `null` for a game without a clock.
  The app keeps the time, and the server does not know how much is left.
- When it is over, or whenever the player asks, the app sends the game with the message as it does for every game played on.

### BoardState

The Practice board as the app sends it with a chat message.

```json
{
  "mode": "puzzle",
  "event_id": null,
  "puzzle": {
    "set_id": "set_01JFZ3M0XK",
    "puzzle_id": "lichess:00sHx",
    "index": 2,
    "status": "failed",
    "wrong_moves": [
      { "fen": "r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R w KQ - 1 9", "uci": "e3h6", "san": "Bh6" }
    ],
    "hints": 0,
    "revealed": true,
    "said": []
  },
  "lesson": null,
  "walk": null,
  "game": null,
  "orientation": "white",
  "start_fen": "r1bq1rk1/pp2pp1p/2np1npb/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R b KQ - 0 8",
  "moves": [
    { "uci": "h6g7", "san": "Bg7", "by": "puzzle" },
    { "uci": "d4c6", "san": "Nxc6", "by": "puzzle" }
  ],
  "fen": "r1bq1rk1/pp2ppbp/2Np1np1/8/4P3/2N1BP2/PPPQ2PP/R3KB1R b KQ - 0 9",
  "drawn": { "arrows": [{ "from": "b7", "to": "c6" }], "squares": ["d5"], "crosses": [] },
  "answer": null
}
```

- `mode` is what the board is being used for: `free` (his own board), `position` or `line` (something the coach showed), `find_move` (a move the coach asked him to find), `puzzle` (a puzzle set) or `lesson` (an opening lesson).
- `event_id` is the id of the coach's `BoardEvent` for `position`, `line` and `find_move`, and `null` otherwise.
- `puzzle` is filled for `puzzle` and `null` otherwise.
  `index` is the puzzle's place in the set from 0, and `puzzle_id` is `null` once the set is finished and its summary shows.
  `status` is `solving`, `solved`, `good` (a good move that is not the answer ended it), `failed` (the solution was shown), `skipped` or `summary`.
  It stays `solving` while the player is asked whether to keep playing from a good move or to look for the better one, and that move is then the last of `moves`.
  While it is `solving`, the coach is not told the solution, its tools keep the move back, and an answer that names it is cut off there and gives a clue instead.
  "Show me the answer" is answered by the app itself, with the move on the board.
  `wrong_moves` are the moves he tried that were not the answer, in order, each with the position he tried it in; they never stay on the board.
  `good_move` is the move, in the same form, that the app has called a good one with a better one to find, while it asks how to go on and once he looks for the better one.
  The coach then says no less of that move than the app did, and still does not name the better one.
  It is `null` or left out when there is none, and an older server ignores it.
  `said` are the remarks the coach made by itself during this puzzle (`POST /api/watch`), so that it knows what it said; it may be left out.
- `walk` is `{ "id": "walk_01JFZ3M0XK" }` while a step of a lesson on the board is on show or waits under something else, whatever the `mode`, and `null` or missing otherwise.
  The coach then knows the step, and "next", "go back", "pause", "why?" and "carry on" mean the lesson.
- `lesson` is filled for `lesson` and `null` otherwise: `{ "lesson_id", "line_id", "part", "finished", "wrong_moves" }`.
  `part` is `learn` (he steps through the line) or `drill` (he plays his side of the line from memory).
  `finished` is true once a drill has reached the end of the line, and false in `learn`.
  `wrong_moves` are the moves he played in the drill that were not the lesson's, each with the position he played it in, as for a puzzle; it is empty in `learn`.
  A `lesson_id` or `line_id` the backend does not know is not an error: the coach is told the lesson is gone.
- `game` is `{ "game_id", "ply" }` on a `free` board that was opened by asking about a move in a reviewed game, and `null` or missing otherwise.
  It tells the coach which game is meant when there are several against the same opponent; an unknown `game_id` is ignored.
- `start_fen` and `moves` are what happened on the board since the coach last saw it.
  `start_fen` is the position the coach last saw, or, if the board has started something new since, the position that started.
  `moves` are the moves played from there, in order, each with `by`: `me` (the player), `coach` (a line the coach played, or a move it made for the player), `engine` (Stockfish as the opponent), `puzzle` (a puzzle's lead-in, the opponent's replies, and a shown solution) or `lesson` (a lesson's move the app played: every move of the line in `learn`, and in a drill the opponent's moves and the lesson's move after a wrong one).
  The coach can read a lesson's lines, so in `learn` the line's own moves count as seen and only the moves he plays off the line are sent.
  It is empty when nothing was played.
  A question about a game played on against Stockfish carries that whole game, on a `free` board: `start_fen` is where it started and `moves` are all its moves by `me` and `engine`, so the coach can say which of the player's moves cost the most.
  A game that goes on from a puzzle's good move starts after that move, which the app has judged already, unless the player has stepped back to before it.
  A question asked while the player looks back from a puzzle into the game it is from carries that game from its first move, by `puzzle`, and after it what was played in the puzzle.
  With the question on the board the moves before the puzzle are left out.
- A game on the board belongs to the board.
  A move typed there ("Nf3", "knight to f3") is played on the board by the app, or refused by it with the reason, and is never sent as a message: the coach in the app has no way to play a move for the player, so there is never a second game.
- When the coach puts one of the open puzzle's own positions on the board before it is solved, the app keeps the puzzle where it was and offers the way back to it.
  `revealed` becomes true only when a line plays a move the player has still to find.
- `fen` is the position on screen, which is not the end of `moves` when he has stepped back.
- `drawn` is what the player has drawn on the position on screen (`fen`): arrows, marked squares, and squares crossed out in red, each list in the order they were drawn.
  Several arrows are a plan in that order, and a cross asks what happens if the piece there goes.
  It is `null` or missing when nothing is drawn, each list may be left out, and each has at most 20 entries, the newest.
  It holds only the player's own marks, never those of the coach, a lesson or the engine.
  At most 20 arrows and 20 squares are taken; when there are more, the app sends the newest.
  A square that does not exist, or an arrow from a square to itself, gets `400`.
  An arrow need not be a legal move: the coach is told which move it would be, or what it points from and to when it is none.
  "This", "here" and "why not this?" then mean the drawing.
  One arrow is a move that Stockfish checks before the coach answers, as it does for a move the player names.
  An arrow for the side that is not to move is told as what it threatens, and one of the player's own while the other side is to move as their next move after the best reply.
  Several arrows are played out as one plan: Stockfish gives the best reply between two moves of the same side, and the plan ends after four drawn moves, with the first mistake, or where an arrow can no longer be played.
  Several arrows from the same piece ask which of those moves is better.
  A marked square is told with who attacks and guards it and what is weak there, and a crossed out piece with what falls once it is gone and the best move that takes, attacks or trades it.
  A question about the drawing is shown on the board before the coach says a word: the plan as a line, a single move with what follows it, and marked squares with what looks at them as arrows.
  With an OpenRouter model, a question that asks only what to think of the drawing, such as "what about this square?", is answered by the server in ready words.
  Where the player has a move to find (a puzzle, a `find_move`, a question in a lesson), nothing is checked, because that could give the move away: the coach is told only what was drawn, and asks them to try it on the board.
  A puzzle takes no move while `fen` is one of the positions before the end of `moves`, or while the app asks how to go on after a `good_move`: the coach then tells them to go back to the puzzle, or to choose first.
  Nothing is checked either for a player who says that they are in a game somewhere else at that moment.
- `orientation` is the player's own side: their colour in a game or against Stockfish, the side to solve for in a puzzle, the lesson's side, and `white` when nothing says otherwise.
  It is not the flipped view, because the coach reads it as who "you" is.
- `answer` is `null` except on a turn the app starts by itself when he plays a move for a `find_move` event: `{ "event_id", "uci", "san" }`.
  The backend grades it against the answers it stored with that event and tells the coach whether it was right.
  An `answer` for an event the backend does not know gets `400`.
- The backend checks the board: every FEN must be legal and every move legal in order from `start_fen`, or the request gets `400`.
  It works out the SAN itself, so the `san` fields are for reading only.

### LessonMove

One move of an opening lesson's line.

```json
{
  "uci": "f2f4",
  "san": "f4",
  "by": "you",
  "note": "The gambit. The f-pawn hits e5 and opens the f-file for your rook.",
  "win": 49.2,
  "popularity": 0.75,
  "games": 4,
  "source": "book"
}
```

- `by` is `you` for a move of the side the player plays in the lesson and `opponent` for the other side's.
- `note` is one or two short sentences from the coach on the idea of the move, or `null`.
- `win` is the player's win chance from 0 to 100 after the move, from Stockfish at depth 18.
- `games` is how many of his games as the lesson's side reached the position before this move, in any move order.
  `popularity` is the share of those games, from 0 to 1, that played this move there, or `null` when `games` is 0.
  The Lichess opening explorer needs an account, so these counts come from his own games only, and a share of 3 games is a share of 3 games.
- `source` says where the move came from:
  - `note`: a line in our own notes on openings that goes through this position, when no named line has the move.
  - `book`: the named lines of the Lichess chess-openings dataset; the line up to and including this move is the start of a line in it.
  - `games`: what was played most often in his games from this position.
  - `engine`: Stockfish's best move at depth 18, past the end of the book and where his games say nothing.

### LessonLine

```json
{ "id": "l1", "name": "Main line", "moves": [LessonMove, ...], "drills": 2, "last_mistakes": 1 }
```

- `moves` is the whole line from the starting position, 8 to 16 moves (plies), ending with a move of his.
  Every line of a lesson starts with the opening's own moves, and no two lines are the same.
- `name` is short, for example "Main line", "If they take with 3...exf4" or "Steinitz Variation, 4.d3".
- `drills` is how many drills of this line he has finished, and `last_mistakes` how many wrong moves the last one had, or `null` before the first.

### LessonSummary

```json
{
  "id": "lesson_01JFZ3M0XKQ7R2W9C4T6YB8N1D",
  "title": "The Vienna Gambit",
  "opening": { "name": "Vienna Game: Vienna Gambit", "eco": "C29" },
  "side": "white",
  "line_count": 5,
  "drilled_lines": 2,
  "puzzle_set_id": "set_01JFZ3M0XK",
  "board": Picture,
  "created_at": "2026-12-20T03:15:00Z"
}
```

- `opening` is the name and ECO code as the chess-openings dataset has them.
- `side` is the side the player plays, `white` or `black`.
- `drilled_lines` is how many of the lines have at least one finished drill.
- `puzzle_set_id` is the lesson's puzzle set, or `null` when no puzzle fitted.
- `board` is the end of the opening's own moves.

### Lesson

A `LessonSummary` plus:

```json
{
  "intro": "The Vienna Gambit hits e5 with f4 before Black is ready...",
  "lines": [LessonLine, ...],
  "your_record": {
    "games": 6,
    "wins": 2,
    "draws": 0,
    "losses": 4,
    "last_played": "2026-12-03T10:41:00Z",
    "leaves": [
      {
        "fen": "rnbqkb1r/pppp1ppp/5n2/4p3/4PP2/2N5/PPPP2PP/R1BQKBNR b KQkq - 0 3",
        "move": { "uci": "e5f4", "san": "exf4" },
        "by": "opponent",
        "lesson_moves": [{ "uci": "d7d5", "san": "d5" }],
        "games": 3
      }
    ]
  },
  "links": [{ "label": "The opening on Lichess", "url": "https://lichess.org/opening/Vienna_Game_Vienna_Gambit" }]
}
```

- `intro` is a few sentences of Markdown from the coach on what the opening is for and the plan.
- `lines` are in the order the coach should teach them, the main line first.
  For a player at `strong` or `master` the first of them part where the player has more than one good move, the best move first.
- `your_record` is his games, in every time class, that reached the opening's position with him on the lesson's side, or `null` when there are none.
  `leaves` lists where those games most often left the lesson's lines, most games first, at most three: the position, the move played there, who played it (`you` or `opponent`), the lesson's moves at that position, and in how many games.
  It is worked out from his games each time the lesson is read, so it keeps up with new games.
- `links` are pages about the opening, each `{ "label", "url" }`.

### GameSummary

One of the player's games in a list.

```json
{
  "id": "143211223344",
  "url": "https://www.chess.com/game/live/143211223344",
  "ended_at": "2026-12-20T03:15:00Z",
  "time_class": "rapid",
  "time_control": "600",
  "color": "white",
  "outcome": "lost",
  "how": "resigned",
  "rating": 1134,
  "opponent": "someone",
  "opponent_rating": 1150,
  "opening": "Philidor Defense",
  "analysed": true,
  "story": "lost_from_winning",
  "verdict": "Winning, then lost it. The turn came when you played 7.Bxg8: your win chance went from 97% to 38%.",
  "accuracy": 58.1,
  "opponent_accuracy": 71.0,
  "mistakes": 1,
  "blunders": 2,
  "patterns": ["missed_mate"],
  "yours": true,
  "players": null,
  "board": Picture
}
```

- `url` is `null` for a game that was pasted without an address.
- `board` is the position after the move that turned the game (`turning_ply` in the review), and the last position when no move did or the game is not analysed.
  `last_move` can be `null` in a game that is not analysed.
- `yours` is `false` for a game of others that was pasted for a review, which counts in nothing that is said about the player.
  Every sentence about it says White and Black. `color`, `outcome` and `by` still go by the side the review is for.
  Its `time_class` is `other`, `color` is the side the review is written for, and `players` names both, such as "Morphy against Duke Karl".
  `players` is `null` for the player's own games, and for one against Stockfish in the app, whose PGN calls them `You`.
- `rating` and `opponent_rating` are `null` when a pasted game does not say them.
- `how` is Chess.com's word for how the game ended, for example `resigned`, `checkmated`, `timeout` or `repetition`, and `lose` when nobody said more.
- `story`, `verdict`, `accuracy`, `opponent_accuracy`, `mistakes` and `blunders` are `null` and `patterns` is empty until the game is analysed.
- `mistakes` and `blunders` count the player's moves that lost 10 to 20 points of win chance, and 20 or more, so that older and newer games can be compared.
  In a `GameReview` they count the labels that the review shows, which can be a few more or fewer.
- `accuracy` is how accurate the player was in the whole game and `opponent_accuracy` how accurate their opponent was, from 0 to 100.
  It is worked out from Stockfish's scores of the whole game: Stockfish's first choice costs nothing, and any other move costs what it gave away, and at least a little (`engine/README.md`, "Conventions").
  So 100 means that every move was a first choice.
  It comes close to the accuracy that Chess.com shows and will not match it.
  It can be further off in games with many mistakes, and it is little tested in bullet games and for players rated over 1200.
  What the API says about several games is an average of these numbers.
- `story` and `patterns` are fixed labels worked out by rule from Stockfish's evaluations, never by a language model; `engine/README.md` lists them.
- `verdict` is one or two sentences built only from stored numbers.

### GameReview

A `GameSummary` plus everything the review screen shows.

```json
{
  "labelled_by": "rules",
  "misses": 1,
  "report": {
    "accuracy_opening": 74.4,
    "accuracy_middlegame": 44.6,
    "accuracy_endgame": null,
    "worst_phase": "middlegame",
    "chances": 3,
    "chances_taken": 1,
    "best_win": 97.0,
    "worst_win": 4.0,
    "clock_move_20": 401.2,
    "under_a_minute_from": null,
    "turning_ply": 13
  },
  "moments": [
    {
      "ply": 13,
      "move": "7.Bxg8",
      "by": "you",
      "label": "Blunder",
      "fen": "rn1q1bnr/ppp1kB1p/3p2p1/4N3/4P3/2N5/PPPP1PPP/R1BbK2R w KQ - 2 7",
      "their_last_move": "6...Ke7",
      "win_before": 100.0,
      "win_after": 38.0,
      "best_move": "Nd5#",
      "best_line": "Nd5#",
      "clock_s": 521.0,
      "spent_s": 12.0,
      "pattern": "Missed a forced mate",
      "contexts": ["opening", "while_ahead"]
    }
  ],
  "moves": [
    {
      "ply": 1,
      "san": "e4",
      "uci": "e2e4",
      "fen_before": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      "label": "Best",
      "by": "you",
      "eval_cp": 30,
      "win": 52.8,
      "best": "e4",
      "clock_s": 598.9,
      "spent_s": 1.1,
      "puzzles": [],
      "mark": "book",
      "brilliant": null,
      "comment": "A book move: King's Pawn Game.",
      "close_call": null,
      "best_comment": null,
      "best_line": [],
      "reply_line": [{ "uci": "c7c5", "san": "c5", "says": "They play the pawn to c5.", "attacks": [] }],
      "stop": false
    }
  ],
  "depth": 18,
  "note": "One game is noise: use it to learn, not to judge progress.",
  "line": [],
  "start_fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  "opening_played": "Philidor Defense",
  "player": "Alex"
}
```

- `labelled_by` says where every `label` of this review comes from, and `label` is one of `labels` in [`shared.json`](shared.json).
  `rules` is for a game whose moves have the labels of `move_labels.py`, which go by the whole game and know `Great` and `Miss`.
  They aim to feel like the ones players know from Chess.com.
  `bands` is for a game that has none of those yet: its labels go by the win chance that each move lost, and there is no `Great` and no `Miss` among them.
  A game never has some of each.
  A game begins with `bands`, and the [job](#job) `labels` gives it the others some minutes later.
  It is `null` for a game that is not analysed.
- `misses` counts the player's moves with the label `Miss`, as `mistakes` and `blunders` count those two here.
  It is 0 with `bands`, and `null` for a game that is not analysed.
- `moments` are what a review talks about, in game order, and every count of them is a count of these.
  Up to 5 are the moves by either side that lost the most expected points while the game was still open.
  Up to 2 more are good moves: brilliant ones first, then the player's great moves and a piece given for less by the best move, then the player's best answer to a mistake, miss or blunder.
  `fen` is the position before the move, and `win_before` and `win_after` are the mover's win chance.
  `pattern` is the title of the kind of mistake and is `null` for the opponent's moves.
- `moves` has every move.
  `label` says how good the move was, `eval_cp` is White's evaluation after the move in centipawns, `win` is the player's win chance after the move, and `best` is Stockfish's move in that position.
  With few pieces left (a rook and a bishop each, or less) the marked moves were searched again at depth 22, and at 26 with pawns only, with the move before them by the same side, so that the mark stands at the move that threw the game away.
  A mate is stored as 10000 centipawns less the distance: `9998` is mate in 2 for White.
  `clock_s` is what the mover had left and `spent_s` what the move took; both are `null` when the game has no clock data.
  `puzzles` lists the ids of the player's own puzzles made from that move.
  `mark` is `book` while the game follows a named opening line, `brilliant` for a brilliant move of either side, and `null` otherwise.
  A move whose `label` is `Inaccuracy`, `Mistake`, `Miss` or `Blunder` is never marked `book` or `brilliant`: the bad label stands.
  `GET /api/brilliant` goes by the rule for brilliant moves alone, so its list can still have such a move.
  It is `missed_mate` or `allowed_mate` when the move missed or allowed a mate but the label is a good one, because the game was already won or lost: the app shows that in place of the label, and counts the move under its label.
  `brilliant` is the `Brilliant` of a move marked so, and `null` for every other move.
  `comment` is one or two sentences about the move, by fixed rules from the stored lines.
  `close_call` is a sentence for a label that only just won against another one, such as "A close call between Mistake and Miss.", and `null` for one that is clear, for `bands`, and where `mark` is shown in its place.
  `best_comment` is one sentence on what Stockfish's move would have done, and `null` when it was played or there is nothing particular to say.
  It says so when that move was a brilliant one that the player missed.
  `best_line` is up to 5 plies from the position before the move and is empty when the move was Stockfish's choice; `reply_line` is up to 5 plies from the position after it.
  Either is longer, up to the 8 plies that are stored, when the sentence about it is about something later in the line.
  `says` is one short sentence about what a move of a line does on the board, said to the player: `you` is their side and `they` the opponent.
  Every move has one, by fixed rules from the position, never written by a model.
  `attacks` are the squares of the pieces the moved piece now attacks, when that is the point of the move, for arrows: two or more for a fork, and usually none.
  `stop` is true for the moves a review stops at: the player's inaccuracies and worse, the opponent's mistakes, misses and blunders, brilliant moves, the player's great moves, a mate the player missed or allowed, a piece given for less by the best move, the best answer to a mistake, miss or blunder unless it only takes the piece that has just moved, and the last move.
- For a game that is not analysed, `report` and `depth` are `null` and `moments` and `moves` are empty.
  `line` then has its moves as `{ "uci", "san" }`, so that it can be played through; it is empty for an analysed game.
- While the job `game` looks at it, the review grows: `moves` has the first moves of the game as far as what is said about them will stay, and `moments` the moments among those.
  `analysed` is still `false`, `line` still has every move, and what is about the whole game (`report`, `verdict`, `story`, the accuracies) is `null`.
  A moment can still drop out when costlier ones follow it, because there are never more than five.
- `start_fen` is where the game began.
  After a set-up position the number and the side of a move come from its `fen_before` and not from its `ply`, no opening is named, and the phases go by the pieces that are left.
- `opening_played` is the opening of the book that the game became, by the name that `POST /api/walks` takes, or `null`.
  It goes by the positions, so a game that came to the Catalan by another order of moves is a Catalan.
  `opening` is the site's own name, which the book may not have.

### Job

Long work in the background.

```json
{
  "id": "job_01JFZ3M0XK",
  "kind": "game",
  "game_id": "143211223344",
  "status": "running",
  "step": "Stockfish is looking at the moves",
  "done": 12,
  "total": 61,
  "error": null,
  "ready": null,
  "ahead": null,
  "asleep": false,
  "created_at": "2026-12-20T03:15:00Z",
  "updated_at": "2026-12-20T03:16:10Z"
}
```

- `kind` is `refresh` (fetch the newest games and analyse the new rapid ones), `game` (analyse one game), `first` (a new player's games) or `labels` (see below).
  `first` starts by itself when a player with an account is added.
  It fetches their games from their day `since` on, the newest 5,000 at the most, and analyses the newest one in full, so that there is something to look at within half a minute or so on a computer that is not busy.
  The review comes first, and the puzzles from the game some time after it.
  Then it does the same for the rest of their newest 40, in parts of 3, 10, 10 and 16.
  After each part the screens can be read again: `ready` on the job counts the analysed games that are on them.
- A `game` has its first moments after some seconds, and `GET /api/games/{id}` shows them as they come.
  `ready` turns from `null` to 1 when the whole review is there and the game is among the others.
  What is left then is the player's kinds of mistakes and the puzzles from the game.
  It does not wait for a `refresh` or a `first` that is going on, except to be put among the others.
- A `refresh` on the hosted copy can take several turns (`POST /api/jobs`), and after each of them the screens can be read again.
  `ready` turns from `null` to a number in the first, and is how many games of the player's `time_class` are analysed and on the screens.
  The games that were fetched are there from then on too, also when none of them was analysed.
  It is `null` again while such a job looks for new games once more, and always for a `refresh` on the player's own computer.
- `labels` gives the moves of analysed games the labels of the `rules` ([GameReview](#gamereview)).
  Nobody starts it: it is there by the time that a `game`, a `refresh` or a `first` is `done`, if any game lacks those labels.
  When it cannot be put in, the job before it is `done` all the same, and the next one puts it in.
  After a `game` it is about that one, which is its `game_id`, and games that were waiting for labels already come after it.
  After a `first` it is about every game, and after a `refresh` about the newest 10 that have none, or as many as came in when that is more.
  On the hosted copy it goes on after both of these until every analysed game has them.
  `ready` is how many games have labels on the screens, so a review is to be read again when it grows.
  Nobody waits for it: it stands still while another job goes on, the app says nothing of it, and it is not counted in `ahead`.
- `status` is `queued`, `running`, `done` or `failed`.
- On the hosted copy the owner's computer does the work, for one player at a time, and everybody's first game comes before anybody's second part.
  A later part steps aside when somebody waits for a first game or for a game they have asked for, and goes on afterwards with what it had found.
  `ahead` is how many players it looks at before this one, or `null` when it is this one's turn or that does not apply.
  `asleep` is `true` when that computer has not been heard of for two minutes: the work is kept, and goes on when it is back.
  A `first` is one job there too, from its first part to its last, and is `queued` between two parts.
  Its `step` is then "4 of 40 games are ready.", and "Waiting for its turn" when it stepped aside or has not begun.
  The same goes for a `refresh` that goes on with further games, with "13 of 20 games are ready.".
  A part that failed is tried twice more by itself, after a minute and after five: the job is `queued` until then, and `step` says what went wrong.
  When `ready` has grown, the next request already reads the new games.
- `step` says what is happening in words for the player.
  A finished refresh that had no games to look at says so there, such as "There are no rapid games in the last 7 days, only 2 blitz."
- When there is something to count, `done` of `total` counts what the step works through (games, moves or puzzles); `total` is 0 otherwise.
- `error` is a sentence that is safe to show, only when `status` is `failed`.

## Endpoints

### GET /notices.txt

The licences of ChessBrain and of the work it includes, as one page of plain text.
It is not under `/api`, and it needs no token and no sign-in, so the app can link to it.

### GET /api/health

Returns `200`:

```json
{
  "ok": true,
  "version": "0.1.0",
  "build": "4f1c09a2be77",
  "claude": "ready",
  "hosted": false,
  "signed_in": true,
  "session_ends": null,
  "account": null,
  "players": [
    { "id": "main", "site": "chess.com", "username": "example_player", "name": "Alex",
      "time_zone": "Australia/Perth", "time_class": "rapid", "since": null, "added_here": false },
    { "id": "p7k2m9x4qd", "site": null, "username": "", "name": "Sam",
      "time_zone": "Australia/Perth", "time_class": "rapid", "since": null, "added_here": true }
  ],
  "counts": {
    "games": 3590,
    "analysed_games": 230,
    "error_events": 900,
    "clusters": 7,
    "my_puzzles": 610,
    "library_puzzles": 6217718
  }
}
```

`claude` says whether the coach can answer: `ready`, `unavailable`, or `unknown` until that has been found out.
The server asks once when it starts, which takes some seconds, and every question the player asks settles it again.
So the app warns only on `unavailable`, and even then the player can still ask, because an answer turns it to `ready`.
When an API key pays for Claude, that one question counts towards the day's limit, and it is not asked when the day has no room for it: `claude` is then `unavailable`.
This endpoint needs no auth so the dev script can poll it.
`hosted` is `true` on the hosted copy, where the app hides what cannot be done there: games between AIs, pasted games, a second player, and fetching games for a player who has `added_here` `false`.
`signed_in` is always `true` when `hosted` is `false`.
On the hosted copy it says whether this browser has a session, and until it does `players` is empty.
`session_ends` is when that session runs out by itself, and `null` without one.
The app keeps that date, so that it can open with what the browser has before this has answered.
`account` is who is signed in on the hosted copy, `{ "email": "alex@example.com", "owner": false, "link_asked": false }`, and `null` anywhere else.
`players` lists each [`Player`](#player) who is here, on the hosted copy only those of the account, the usual player first and then in the order they came; the app offers a switch when there is more than one.
It is empty when nobody has been set up yet, and then the app shows its first visit.
`time_zone` is the IANA name of the zone their days and times are shown in.
`counts` is about the usual player, and `null` unless it was asked for with `?counts=true` by a browser that is signed in, on the hosted copy as the owner.
Counting takes longer than everything else here together, and a first visit waits for this answer.

### POST /api/sign-in/code

Only on the hosted copy, like everything down to `DELETE /api/account`.
Sends an email with a sign-in code to any address.
Request: `{ "email": "alex@example.com", "ask": null }`, where `ask` is what the answer to an earlier request had, when the same browser asks for the same address again.
Returns `200` once the mail service has taken the email:

```json
{
  "ask": "Yk3v...",
  "sent": true,
  "again_at": "2026-12-20T03:16:00Z",
  "expires_at": "2026-12-20T03:30:00Z"
}
```

- The code has 8 digits, works once, for 15 minutes and for 5 tries, and only together with this `ask`, so only in the browser that wanted it.
  The app keeps `ask`, the address and both times in the browser for as long as the code lives, so that the step is still there when a phone has loaded the page again.
- An address gets one email a minute.
  Asked again before `again_at` with the same `ask`, nothing is sent, the first code goes on working, and the answer has `sent` `false` and the times of that first code.
  With another `ask` or none it is `429`.
- A new code for the same `ask` takes the place of the one before it.
- The answer never says whether the address has an account.
- `400` with `bad_request` when it is no address.
- `429` with `too_many` and `retry_at` when the address, the network or the site has had all the emails it can have for now.
- `503` with `unavailable` when the email could not be sent.
- `403` with `closed` when this address may not have an account, because the site is not open.

### POST /api/sign-in

Request: `{ "ask": "Yk3v...", "code": "12345678" }`.
Everything but the digits of `code` is passed over, so a pasted "1234 5678" is right.
Returns `200` with `{ "ok": true }` and sets the session cookie.
The first time it makes the account.

- `400` with `bad_request` when the code is wrong.
- `400` with `expired` when it has run out or been used, or when no code belongs to `ask`.
- `429` with `too_many` and `retry_at` after five wrong tries, which end the code: `retry_at` is when a new one can be asked for.
  A network that has entered too many wrong codes gets the same, and the app says the same: that there were too many tries, and when a new code can be asked for.
- `403` with `closed` when the code is right and the site has no room for another account, or the owner has stopped this one.

### POST /api/sign-out

Ends the session and removes the cookie.
Request: none, or `{ "everywhere": true }` to end every session of the account.
Returns `{ "ok": true }`.

### GET /api/account

```json
{
  "email": "alex@example.com",
  "owner": false,
  "link_asked": true,
  "session_ends": "2027-01-19T03:15:00Z",
  "sessions": 2,
  "link_from": null
}
```

- `link_asked` is whether the first visit's question about an account on Chess.com or Lichess has been answered or closed, in any browser, so that it comes once.
  The owner's is always `true`.
- `sessions` counts the browsers that are signed in, this one included.
- `link_from` is `null` when an account on Chess.com or Lichess can be linked now, and otherwise the time from which it can.
  Two can be linked in 30 days, because the analysis of each takes a computer two hours.

### PATCH /api/account

Request: `{ "link_asked": true }`.
Returns the same as `GET /api/account`.

### DELETE /api/account

Deletes the account and everything that belongs to it, for good: the address, the sessions, the player with their games, puzzles, talks and notes.
Returns `{ "ok": true }` and removes the cookie.
Nobody can sign in to it from that moment, and the same address can make a new account.
The files and tables go in the same request.
What was cut short, or is written by a request that was still under way, goes after the next time somebody signs in, and nobody can reach it meanwhile.
What the account used of the coach and of Stockfish still counts for everyone together, without anything that says whose it was.
The owner's gets `409` with `conflict`: it is not deleted here.

### POST /api/players/look-up

Whether an account exists, and who it is, before anything is added.
Request: `{ "site": "chess.com", "username": "example_friend" }`, where `site` is `chess.com` or `lichess`.
An `@` or a profile address instead of the bare name is understood.

```json
{
  "site": "chess.com",
  "username": "example_friend",
  "name": "Sam Example",
  "title": null,
  "url": "https://www.chess.com/member/example_friend",
  "joined_at": "2021-03-01T10:00:00Z",
  "last_online_at": "2026-12-20T03:15:00Z",
  "ratings": { "rapid": 1134, "blitz": 980, "bullet": null, "daily": null },
  "level": "club",
  "player_id": null
}
```

- `name` and `title` are what the account shows to everyone, or `null`.
- `ratings` has `null` for a kind they have not played.
- `level` is the `name` of the level these ratings give, or `null` without any.
  It goes by rapid first.
  Once their games are here, the level goes by the kind of game they play most, so it can change then.
- `player_id` is the player here who has this account already, or `null`.
  On the hosted copy it is only ever a player of the same account.
  Two people there can link the same name, because nobody proves that a name is theirs, and what it shows is public.
- `404` with `not_found` when there is no such account, `400` with `bad_request` when it was closed or the name cannot be one, `429` with `too_many` when the site asks us to slow down, and `503` with `unavailable` when it does not answer.

### POST /api/players

Adds a player and returns their `PlayerDetails`.
Send an account, or how well they play:

```json
{ "site": "chess.com", "username": "example_friend", "since": "2026-09-27", "name": null, "level": null, "time_zone": "Europe/London" }
```

```json
{ "site": null, "username": null, "name": "Sam", "level": "new", "time_zone": "Europe/London" }
```

- `since` is the day from which games are brought in, not after today and not before `2007-01-01`, and may be left out: then it is the day three months ago.
  Any other day gets `400`, and so does one that is no day.
  It goes with an account only, or the answer is `400`.
- `time_zone` is the browser's own IANA name, and may be left out.
- `name` is at most 40 characters, and may be `null`: then the coach uses no name, and `PATCH /api/player` can give it later.
- `level` is a `name` from [`Level`](#level), or `null` when they have not said: then it goes by the rating, as soon as there is one.
  Without an account it has to be sent, also when it is `null`.
- With an account, the job `first` has been started and is in `job`.
  On the hosted copy `rating` is `null` and the level `unknown` until the first games are there, so the app shows what `look-up` said meanwhile.
- An account that `look-up` showed in the last 10 minutes is taken as it was, and the site is not asked again.
- The errors are those of `look-up`, and `409` with `conflict` when the account is already here.
- Players are kept in the data folder of this computer, each in a folder of their own.
- On the hosted copy this makes the one player of the account, which has `added_here` `true`, and sets `link_asked`.
  `409` with `conflict` when it has one, or is the owner's, and `429` with `too_many` and `retry_at` when `link_from` has not come yet or too many people are waiting for their first game.

### GET /api/player

The `PlayerDetails` of the player the request is about.

### PATCH /api/player

Changes the player the request is about, and returns their `PlayerDetails`.
Send only what changes:

```json
{ "name": "Sam", "level": "beginner", "time_zone": "Europe/London", "time_class": "blitz" }
```

- `level: null` goes back to the rating, and `name: null` to no name.
- `{ "site": "chess.com", "username": "example_friend", "since": "2026-09-27" }` gives an account to a player who had none, and starts their `first` job.
  A player who has an account keeps it: `409` with `conflict`.
  On the hosted copy it has the same `429` as adding a player.
- `{ "since": "2025-12-27" }` alone, an earlier day than before, brings in older games with a `refresh` job.
  That one is `job` in this answer, whatever else is `queued` or `running` for them.
  On the hosted copy it takes the place of one that is still `queued` for another day, which then gets `404`.
  The same day or a later one gets `400`, and so do a day before `2007-01-01` and any day for a player whose `since` is `null`: all their games are here.
- On the hosted copy a player from the settings can only change their `level`; anything else gets `503` with `unavailable` for them.
- The usual player can be changed like any other.
  Their file in `.local` is left as it is, and what was changed in the app is used instead of it.

### DELETE /api/player/account

Only on the hosted copy: unlinks the account on Chess.com or Lichess from the player the request is about.
Its games go for good, with their analysis and the puzzles and numbers made from them.
Puzzle sets, talks, lessons and notes stay, and so does the player, who now has no account.
Their `time_class` is `rapid` again, as for somebody new, until the next account's games say what they play.
Work that is going on for them is stopped, and nothing of it is shown any more.
Returns the `PlayerDetails`, also when the storage does not answer: nobody sees the files from then on, and they are deleted later.
A player without an account gets `409` with `conflict`, and one from the settings `503` with `unavailable`.
On a computer of the player's own this address does not exist.

### GET /api/notes

What the coach keeps about the player between conversations, for them to read and to delete.

```json
{
  "plan": {
    "id": "plan_01J...", "title": "Two weeks before your tournament", "repeats": false,
    "days": [{ "on": "2026-12-24", "what": "30 minutes of hard tactics" }, { "on": "2026-12-25", "what": "Rest" }],
    "today": "2026-12-24", "created_at": "..."
  },
  "notes": [{ "id": "mem_01J...", "kind": "goal", "text": "You want to reach 1300 rapid", "created_at": "..." }]
}
```

- `plan` is the one plan they have, which the coach's tool `training_plan` keeps, or `null`.
  `days` follow one another, and `today` is the date in the player's time zone.
  One that `repeats` starts over after its last day, and `days` are then those of the round that today is in.
- `notes` are the open ones, newest first.
  `kind` is `goal`, `session` (what was worked on), `check` (what to look at next time) or `preference` (how they want to be spoken to).
  They speak to the player as "you".

### DELETE /api/notes/{id}

Deletes a note or the plan for good.
Returns `200 { "ok": true }`, or `404` with `not_found`.

### DELETE /api/player

Removes the player the request is about, with everything saved for them, and stops their jobs.
Returns `{ "id": "p7k2m9x4qd", "backup": "..." }`, where `backup` is the folder everything of theirs stays in.

- Nothing is erased: the folder is where it was and the app no longer reads it, until someone deletes it by hand or the player is brought back.
- The app says beforehand what goes, from `saved` and `games` in `PlayerDetails`, and offers to undo it afterwards.
- A player who was not added in the app gets `409` with `conflict`.
- On the hosted copy it answers `503` with `unavailable`, like restoring one: there `DELETE /api/account` is the way, and it is final.

### GET /api/players/removed

Who was removed and can still be brought back, the last one first.

```json
{ "players": [{ "id": "p7k2m9x4qd", "name": "Sam", "username": "", "site": null }] }
```

The hosted copy has none.

### POST /api/players/restore

Request: `{ "id": "p7k2m9x4qd" }`.
Puts a removed player back as they were and returns their `PlayerDetails`, or `404`.

### GET /api/profile

Returns `200`:

```json
{
  "player": {
    "username": "example_player",
    "name": "Alex",
    "rapid_rating": 1134,
    "level": Level,
    "analysed_games": 230,
    "analysed_from": "2026-10-01T01:10:30Z",
    "analysed_to": "2026-12-19T12:00:00Z"
  },
  "clusters": [],
  "suggestions": [
    "10 puzzles on my biggest weakness",
    "10 puzzles from my Caro-Kann games",
    "Why do I keep losing endgames?",
    "How have my recent games gone?"
  ]
}
```

- `analysed_games`, `analysed_from` and `analysed_to` are about rapid games only, like the progress report.
- `player.name` is what the coach calls the player, or `null` when no name is set.
- `clusters` is a list of `Cluster`, largest `share_of_loss` first.
- `suggestions` is 3 or 4 starter prompts for the empty chat screen, worded the way the player would ask, built from his most played opening and his clusters.
  A player with no analysed games gets ones that suit their level.

### POST /api/chat

Request:

```json
{
  "session_id": null,
  "message": "What if I take the knight here?",
  "board": BoardState
}
```

- `session_id` is `null` to start a conversation, or the id from an earlier `session` event to continue it.
  A `session_id` the backend does not know (for example after its state was reset) gets `404` with `not_found`.
  The app then carries on in a new conversation: it sends the same message again with `session_id: null` and marks the break in the transcript.
- `board` is optional and describes the Practice board as it is when the message is sent (see `BoardState` below).
  The app sends it with every message, so "what if I take here?" and "why was that wrong?" need no explanation.
  The backend gives it to the coach at the start of its turn in a compact form.
  A board with an illegal position or move gets `400` with `bad_request`.
- `message` is 1 to 20,000 characters, so that a whole game fits.
  A position (FEN) or a game or line (PGN) in it is read and checked before the coach sees it, and the coach is told what it is, who is better, and which move cost each side the most.
  A game ends at the first word that is no move, comment or mark, so a move in the question after it is not played.
  Its positions may then go on the board, which is up to the coach: the message by itself changes nothing there.
  A FEN or a PGN in it is read by the server, and its positions may then go on the board.
  It is empty only on a turn the app starts by itself because he answered a move the coach asked him to find (`board.answer` is set); any other empty message gets `400`.
- The app stores the board it sent with the message, so Retry sends the same board again.

Response is `200` with `Content-Type: text/event-stream`.
Each event is `event: <name>`, then `data: <one line of JSON>`, then a blank line.
The backend sends a comment line `: ping` at least every 15 seconds while a turn is running (it sends one after 10 quiet seconds).
The app takes a stream that brings nothing at all for 30 seconds, three of those pings, for a broken connection: it closes it and reads the answer back with `GET /api/chat/{session_id}`.

| Event | Data | Meaning |
|---|---|---|
| `session` | `{ "session_id": "...", "turn": 17 }` | Always first. `turn` is the number of this question and its answer, for [`PUT .../heard`](#put-apichatsession_idturnsturnheard). |
| `text_delta` | `{ "text": "..." }` | Append to the assistant's current message. Markdown. With an OpenRouter model the whole answer comes in one, after it has been checked, so the app shows that the coach is working until then. Claude's words come as it writes them: its first words wait until there are 80 letters, or a second sentence begins and they say "you", because short words before a tool are the coach talking to itself and are not sent. Its numbered lines are played through on the way: a move it copied wrongly is put right from what a tool returned, and a line that cannot be played ends before the first move that breaks it. A PGN from `write_pgn` comes last, as a code block of its own. |
| `tool_start` | `{ "id": "...", "name": "search_my_puzzles", "label": "Searching your games" }` | A tool call began. `label` is short, present tense, and readable. |
| `tool_end` | `{ "id": "...", "ok": true, "summary": "Found 23 of your puzzles" }` | The matching tool call finished. `summary` is a short result line in plain words, such as "Checked your mistakes", never a row count. A failed call says only that it did not work. |
| `puzzle_set` | `{ "set": PuzzleSetSummary }` | The coach created a puzzle set, or found one the player asked for. The app shows a card, and opens the set by itself: on this board when nothing is going on there, otherwise on a second one. |
| `board` | `BoardEvent` | The coach put something on the Practice board: a position, a line or a move to find. The app shows it on the board and a small snapshot of it at this point in the reply; tapping the snapshot puts it back on the board. |
| `lesson` | `{ "lesson": LessonSummary }` | The coach created an opening lesson. The app shows a card that opens it. |
| `choices` | `Choices` | Answers to press, for the words before them. At most one in a turn, near its end. |
| `play` | `PlayStart` | A game against Stockfish that starts now. |
| `watch` | `{ "on": true }` | The player asked the coach to watch them solve, or to stop. The app then uses `POST /api/watch`, or no longer does, until they change it. |
| `level` | `{ "level": Level }` | The player said how well they play, and it was kept. |
| `error` | `{ "code": "unavailable", "message": "...", "retry_at": "..." }` | The turn failed. No more content follows except `done`. `signed_out` means Claude Code has no login on the backend's machine. `unavailable` is also the code when a limit on the coach's money is used up: the message says whose and until when ("You have used your part of the coach for today. It is back tomorrow at 8:00 am."), and only then there is `retry_at`, the same time in UTC. It is the code as well when an API key pays for Claude and one answer reached the most it may cost ("This answer reached the most that one answer may cost and was stopped. Please ask for less at a time."). |
| `done` | `{}` | Always last. |

The app skips an event that it does not know or whose data is not as described here, and the answer goes on without it.
Text deltas that arrive after a `tool_end` belong to the same assistant message.
The backend starts the first text after tool calls with a blank line, so it begins a new paragraph.
The app renders tool calls, puzzle set cards, lesson cards and board snapshots inline in the order they arrive.
A `board` event follows the `tool_end` of the coach tool that made it, such as `show_position`, `show_line` or `explain_move`, a `puzzle_set` event that of a tool such as `create_puzzle_set` or `build_training_set`, and a `lesson` event that of `create_opening_lesson` or `opening_lines`.
The others follow the `tool_end` of the tool that made them in the same way.
`SHOWN` in `engine/src/chess_coach/coach/tools.py` says which tool can make which.
A step of a lesson on the board is a `board` event whose `walk` is set.
When a question plainly needs one look-up, the server runs it before the model is asked, so its `tool_start`, `tool_end` and `board` come first and the words after them.

Some messages are answered by the server at once, without the model:

- a pressed choice, as long as it belongs to the newest words of the coach, or to the lesson on the board;
- "teach me the Alien Gambit", when exactly one opening or note has that name;
- with a lesson on the board "next", "go back", "pause", "carry on", "again", "a clue", "just tell me" and the like, or a move typed as the answer;
- in a puzzle "give me a clue" and "show me the answer";
- "show me this on the board" and the like, once the coach has told a line: that line comes as a `board` event, or a few words say that it is on the board already;
- "what should I do next" and "show me my path", unless the board comes with moves played on it, where it is a question about that game;
- a message that is only the player's rating, such as "I'm 1200";
- "what is my plan today" and the like, once there is a training plan, with the same exception.

The stream looks the same, and this works also when the coach itself cannot answer, for example without a Claude login.

Only one turn can run per session.
A second `POST /api/chat` for a session with a running turn gets `409` with code `conflict`.
The exception is a turn whose app has gone away (closed, reloaded or cut off mid-reply): the backend stops it, waits up to 15 seconds for it to end and then starts the new turn.
This is what lets Retry work right after the app is reopened.

When the app goes away and asks nothing new, the turn goes on to its end and the answer is kept.
One that has not ended 10 minutes after the app went away is stopped.
On the hosted copy an answer that is not done after 240 seconds ends with an `error`, whether the app is there or not, because the request itself is ended after 300.
`GET /api/chat/{session_id}` reads it back.

### GET /api/chat/{session_id}

The whole conversation, for an app that was closed, reloaded or cut off, or that is opened somewhere else.

```json
{
  "session_id": "5f0c1b1e-6c0e-4b57-9f0e-2f1f6f0f3c11",
  "turns": [
    {
      "id": 17,
      "message": "What do I keep getting wrong?",
      "board": null,
      "status": "done",
      "events": [
        { "event": "tool_start", "data": { "id": "t1", "name": "get_mistakes", "label": "Looking for repeated mistakes" } },
        { "event": "tool_end", "data": { "id": "t1", "ok": true, "summary": "Checked your mistakes" } },
        { "event": "text_delta", "data": { "text": "You leave pieces where they can be taken." } }
      ],
      "created_at": "2026-12-23T03:15:00Z",
      "heard": { "verdict": "missed", "words": "I meant in the opening" }
    }
  ]
}
```

- `turns` is oldest first. A turn is there from the moment `POST /api/chat` answers `200`.
- `message` and `board` are what the app sent. `board` is a `BoardState` or `null`.
- `status` is `running`, `done`, `stopped` (by `interrupt`, or by the next question) or `failed`.
  A turn whose server stopped in the middle of it is `failed`, with no events.
- `events` is what the stream sent for that turn, in order, without `session` and `done`, and with text that follows text joined into one `text_delta`.
  Feeding them to the code that reads the stream rebuilds the answer.
  An app that has seen a part of the answer counts the events it acted on, without the text, and does only what the ones after them say.
  So these are the same events in the same order as in the stream.
  It is empty while the turn is `running`: ask again every few seconds until it is not.
- `id` is the number of the turn, the `turn` of its `session` event.
- `heard` is what the player said about the answer, or `null`.
- A conversation from before this route existed has only the turns since.
- An unknown `session_id` gets `404` with `not_found`.

### PUT /api/chat/{session_id}/turns/{turn}/heard

Keeps what the player says about one answer, in the place of what they said about it before:

```json
{ "verdict": "missed", "words": "I meant in the opening" }
```

- `verdict` is `helped`, `wrong` (the answer is not right) or `missed` (it is not what was asked).
  `null` takes back what was said, with its words.
- `words` is one line of the player's own, at most 300 characters, or `null`.
  Line breaks in it become spaces.

Returns what is kept, `{ "heard": { "verdict": "missed", "words": "I meant in the opening" } }`, or `404` with `not_found` when the conversation is deleted or has no such turn.

It is kept with the question and the answer, and is deleted with the conversation.
The coach is not told.
`chess-coach heard` puts it together with the questions in a file on the computer it runs on, and no address gives that file out.

### GET /api/chats

The player's conversations, the one used last first, for the list of threads.

Query: `limit` (1 to 100, default 50) and `before`, the `next` of the answer before.

```json
{
  "chats": [
    {
      "session_id": "5f0c1b1e-6c0e-4b57-9f0e-2f1f6f0f3c11",
      "name": null,
      "color": "teal",
      "message": "Why was 7.Bxg8 so bad?",
      "about": { "kind": "game", "id": "143211223344", "title": "Loss to example_friend" },
      "board": {
        "fen": "r1bq1rk1/pp2ppbp/2Np1np1/8/4P3/2N1BP2/PPPQ2PP/R3KB1R b KQ - 0 9",
        "orientation": "white",
        "last_move": { "uci": "d4c6", "san": "Nxc6" }
      },
      "turns": 4,
      "status": "done",
      "started_at": "2026-12-23T03:15:00Z",
      "used_at": "2026-12-23T04:02:00Z"
    }
  ],
  "next": null
}
```

- `next` is `null` when these are all there are.
  Otherwise there are older ones, and `GET /api/chats?before=<next>` gives them.
- `name` and `color` are what `PATCH` kept, or `null`.
- `message` is the first thing the player said, cut at 200 characters.
  A position written in it (FEN) is left out, and one that is nothing else is "A position, White to move".
  It is empty when the conversation began with a move that answered the coach.
- `about` is the first thing the conversation was about, from the boards that were sent and from what the coach opened, or `null` when it was about nothing in particular.
  `kind` is `game` (a reviewed or pasted game), `ai_game`, `puzzles` (a puzzle set), `lesson` (an opening lesson) or `walk` (a lesson on the board), and `id` is the one its own address takes.
  `title` is `null` when the server does not have the thing any more.
- `board` is a `Picture` of the position that the newest board shows: what the coach put on it last, with a line played as far as it plays by itself, and otherwise the board that was sent.
  It is `null` when there never was one.
- `turns` is how many questions there are, and `status` is that of the newest one, as in `GET /api/chat/{session_id}`.
- `used_at` is when the last question was asked.
  A new name or colour does not change it.
- A conversation is in the list from the moment its first `POST /api/chat` answers `200`.
  A thread of the web app that nothing was asked in is only in `GET /api/threads`.

### PATCH /api/chat/{session_id}

Keeps the name the player gave the conversation, and its colour, so that they are the same on every device.
Send only what changes:

```json
{ "name": "My Alien Gambit", "color": "teal" }
```

- `name` is at most 80 characters, and `null` or only spaces takes it away.
- `color` is one of the app's own names for the colours of threads, in small letters, or `null`.
  The server keeps it and does not read it.

Returns the conversation as `GET /api/chats` has it, or `404` with `not_found`.

### DELETE /api/chat/{session_id}

Deletes the conversation, and stops the answer when one is being written.
Returns `200 { "ok": true }`, also when it is deleted already, or `404` with `not_found` when there is none.

It is gone from every address at once, and `POST /api/chat/{session_id}/restore` brings it back for 10 minutes.
After that every word of it is deleted for good, the next time a list of conversations is asked for.
On the player's own computer the file that Claude Code kept of the conversation is deleted with it.
If that file cannot be deleted, the failure is logged and the list is answered all the same.
What the coach made in it stays: puzzle sets, lessons, and lessons on the board.

### POST /api/chat/{session_id}/restore

Undoes `DELETE`.
Returns the conversation as `GET /api/chats` has it, with its name and colour, or `404` with `not_found` when it is too late.

### POST /api/chat/{session_id}/interrupt

Stops the running turn for that session.
Returns `200 { "ok": true }` whether or not a turn was running.
The open stream then ends with `done`, with no `error` event.
A tool call that the interrupt cut off ends with `tool_end` `{ "ok": false, "summary": "Stopped" }`, and the app shows it as stopped rather than failed.

### GET /api/threads

The threads of the web app with their boards, so that a player finds the same ones on every device.
A browser keeps its own and never waits for these.
The words of a conversation are not in them: `GET /api/chat/{session_id}` has those.

Query: `since` (default 0), the `rev` of the newest change that the browser has.

```json
{
  "threads": [
    { "id": "t_mz1k3f_1_x7c2q", "rev": 41, "age": 86400000, "thread": { "name": "My Alien Gambit", "color": "teal", "boards": [] } },
    { "id": "t_mz1k9a_4_p0d8w", "rev": 42, "age": 1500, "thread": null }
  ],
  "rev": 42,
  "more": false
}
```

- Every change of any thread has the next number, `rev`, and a thread has that of its last one.
  The answer has the threads whose number is higher than `since`, the lowest first.
- `age` is how many milliseconds ago the player changed it.
  It is no time of day, because the clocks of two devices are not the same.
- `thread` is what the app sent, and the server does not read it.
  The app checks it like everything else that comes out of storage.
  It is `null` for a thread that is deleted.
  Those are in the answer with `since` 0 as well: a browser can have sent a thread before it heard of any number, and a browser that never had the thread leaves it.
- The `rev` beside the list is that of the newest change of all.
  When it is lower than what the browser has, the server has lost its threads, and the browser sends its own again.
- An answer holds about a million characters.
  With `more` there are others, and `since` with the `rev` of the last thread in the list gives them.

### PUT /api/threads/{id}

Keeps a thread as it is on this device now.
`id` is the app's own, of letters, digits, `-` and `_`, at most 80.

```json
{ "rev": 41, "age": 1200, "thread": { "name": "My Alien Gambit", "color": "teal", "boards": [] } }
```

- `rev` is that of the change this device knew when the player changed the thread, and 0 for a thread that was never sent.
- It is kept when that is still the thread's last change, and also when the server has no such thread.
  Then the answer is `{ "rev": 43, "theirs": null }`, with the number of this change.
- When somebody else has changed or deleted it since, nothing is kept, and `theirs` is the thread as `GET /api/threads` has it.
  The app puts the two together and sends that, or takes the thread away when it is deleted.
- An answer with a `rev` that is no higher than the one that was sent comes only from a server that has lost its threads and has been filled again by another device.
  The browser then sends all of its own again, and asks for all that are there.
- A deleted thread comes back when `rev` is that of its deletion, which is what Undo does.
- `400` with `bad_request` when the thread has more than 256,000 characters, or when it would be one more than the 1,000 that a player can have.
  The app then keeps it in the browser only.

### DELETE /api/threads/{id}

Deletes a thread for every device, with everything in it.
What stays is its id and that it is deleted.
Returns `{ "rev": 44 }`, also when it is deleted already, or `404` with `not_found` when there never was one.
Its conversation is deleted by `DELETE /api/chat/{session_id}`.

### POST /api/walks

Starts a lesson on the board without the coach, for a button beside an opening or a note.
Send exactly one of `opening` (its name), `note` (the id of a teaching note), `line` or `step`:

```json
{ "opening": "Caro-Kann Defense: Alien Gambit", "how": "together", "side": null, "session_id": null }
```

- `line` is `{ "fen": "...", "moves": ["e2e4"], "title": "..." }`: any legal line of 1 to 40 moves, UCI or SAN.
- `step` is the id of a step of [`GET /api/path`](#get-apipath) that has boards of its own: a few positions that ask again for what its lesson showed.
- `how` is `together`, `you_play` or `watch`.
- `side` is `white`, `black`, or `null` for the side that plays the opening.
- `session_id` is the conversation it belongs to, or `null`.

Returns `200` with the `Walk` at its first step, `404` with `not_found` for an opening or a note that does not exist or has nothing to show on a board, or `400` for a line that cannot be played.
The first opening on a new installation waits some seconds for the opening book to be fetched, and `503` with `unavailable` means that it could not be.
It waits for no long search, because later parts are worked out afterwards.

### GET /api/walks

`200 { "walks": [WalkSummary, ...] }`, the last one used first, at most 30.
A `WalkSummary` is a `Walk` without `says` and `choices`, and its `board` is a `Picture` of where the lesson stands instead of a `BoardEvent`.
A lesson that was left half way goes on where it was, on any day.

### GET /api/walks/{id}

The `Walk` at the step where the player is, or `404`.

### POST /api/walks/{id}/go

Moves to another step and returns the `Walk`.

```json
{ "to": "next", "part": null, "how": null }
```

- `to` is `next`, `back`, `again` (this step from its beginning, which also ends a pause), `start` (the first step of the part) or `pause`.
  `next` from the last step of a part goes to the next part that is not done, those left out before it included, and when every part is done it stays there with `status` `done`.
  A part is done when it is left from its last step, by `next` or by `part`.
- `part` goes to the first step of that part, and `to` is then left out.
- `how` changes how the rest is taken.
  The player stays at the same moves, so `step` and `steps` can change with it.
- `next` past a question that was not answered is allowed: the answer is then part of the next step.
- A part that is still being worked out is waited for, which can take some seconds.

### POST /api/walks/{id}/try

The move the player played for a `find_move` step.
Request: `{ "move": "g5f3" }`, UCI or SAN.

```json
{
  "result": "wrong",
  "says": "That is safe, but it gives them time. Look for something to take first.",
  "line": [{ "uci": "g5f3", "san": "N5f3", "says": "You play your knight to f3.", "attacks": [] }],
  "arrows": [],
  "highlights": ["g5"],
  "tries": 2,
  "choices": null
}
```

- `result` is `right`, `good` (as good, but not the move of this lesson: the app takes it back and the player tries again) or `wrong`.
  In the lesson of an ending as good means that it wins too, or holds the draw too, by the endgame tablebase; elsewhere Stockfish decides.
- `says` is the coach's reaction, for the conversation.
  It never names the answer unless `result` is `right`.
- `line` is what a wrong move runs into, with the words of `POST /api/wrong-move`, for the app to play when the player wants to see it.
  It is empty for `right` and `good`.
- `arrows` and `highlights` go on the board as they are.
  After the second wrong try they point at the piece to move.
- After a `right` move the app leaves it on the board and asks for the `next` step, at once in `you_play` and with Next otherwise.
- A move that is not legal there, or a step that asks nothing, gets `400` with `bad_request`.

### POST /api/walks/{id}/help

A clue for a `find_move` step, or its answer.
Request: `{ "show": false }`.
Returns the same shape as `try`, with `result` `clue` or `shown`.
Each clue says a little more than the one before, and with `show` the `line` is the answer to play on the board; then `next` goes on.

### POST /api/watch

Whether the coach has something to say while the player solves.
The app sends it only while the coach may speak up by itself ("Speaks up" under You, which "watch me solve" and "stop watching" set too): after every wrong try, when a puzzle has ended, when the set is finished, and when `again_s` seconds have passed without a move.
When a puzzle has ended it posts the attempt first, because the word at the end of a set counts them.

```json
{
  "board": BoardState,
  "seconds": 74,
  "said": [{ "puzzle_id": "lichess:00sHx", "reason": "stuck" }]
}
```

```json
{
  "say": {
    "reason": "second_miss",
    "text": "Look at everything you can take. One of those captures works.",
    "choices": { "prompt": null, "options": [{ "label": "Give me another clue", "message": "Give me another clue.", "do": null }] }
  },
  "again_s": null
}
```

- `seconds` is the time since the last move on this puzzle, or since it came up.
- `said` is what the coach has said in this set so far, with the `reason` of each.
- `say` is `null` most of the time.
  The app adds `text` to the conversation as the coach's words, without a sound and without taking the board.
- `choices` work like those of the coach's own words: pressing one sends its `message`, and "Give me a clue", "Show me the answer", "Let me keep looking", "Three more like it" and "More like the ones I missed" are answered at once.
- What a wrong try runs into (`POST /api/wrong-move`), why the answer works and how many were right are for the app to say, so they are not in `text`.
- `reason` is `second_miss`, `stuck`, `hard` (solved, but with trouble), `missed` (the solution was shown) or `set_done` (more than half of the missed ones share an idea).
  Somebody counts as stuck after twice the time they usually take for a puzzle, and before eight solved puzzles after a guess by their level.
- There is at most one remark while a puzzle is being solved and one after it, and after two puzzles in a row with a remark after them the next one passes in silence.
  Nothing gives the answer away: that is for the player to ask.
- `again_s` is how long to wait without a move before asking again, or `null` for not at all.
- It is worked out without the model and takes about as long as `POST /api/wrong-move`.

### GET /api/puzzle-sets

Returns `200 { "sets": [PuzzleSetSummary, ...] }`, newest first.

### GET /api/puzzle-sets/{id}

Returns `200` with a `PuzzleSet`, or `404`.

### POST /api/attempts

Records one finished attempt at one puzzle.

```json
{
  "id": "att_mc1x2y3z_1_k3f9a",
  "set_id": "set_01JFZ3M0XK",
  "puzzle_id": "lichess:00sHx",
  "result": "solved",
  "first_try": true,
  "mistakes": 0,
  "hints": 0,
  "ms": 18450
}
```

- `id` is chosen by the app, one for each attempt, up to 120 characters.
  An attempt sent again under the same `id` gets the same answer and is kept once, so the app can safely repeat one whose answer got lost.
  It may be left out or `null`, and then every request counts.
- `result` is `solved`, `good`, `failed` (the solution was revealed), or `skipped`.
  `good` is for a puzzle that the player ended with a move that is not the answer and still holds or improves their chances.
  It counts as done and is never a failure: it does not come back like a puzzle that went wrong, it is not right the first time, and the rates leave it out.
  It is stored as `skipped` with `good` set to 1, so that a version from before there was such a result passes over it.
- `first_try` is true only when the puzzle was solved with no wrong move, no hint, and no reveal.
- `set_id` may be `null` for a puzzle played outside a set.
- `ms` is the time from the first position to the end, at most 86,400,000 (a day): the app sends that for a puzzle that stood on the board for longer, and more gets `400` with `bad_request`.

Returns `200 { "ok": true }`.

- An unknown `set_id` gets `404` with `not_found`.
- A `puzzle_id` that is not in the set gets `400` with `bad_request`, and so does `first_try: true` with a `result` other than `solved`.
- The app also sends `id`, its own name for this attempt, which stays the same when it sends the attempt again.
- The app queues attempts it could not post and sends them later; it drops an attempt the backend refused with `404` or `400`, because sending it again cannot succeed.

### GET /api/lessons

Returns `200 { "lessons": [LessonSummary, ...] }`, newest first.

### GET /api/lessons/{id}

Returns `200` with a `Lesson`, or `404`.

### POST /api/lesson-progress

Records one finished drill of one line.

```json
{ "id": "att_mc1x2y3z_2_p7c4d", "lesson_id": "lesson_01JFZ3M0XKQ7R2W9C4T6YB8N1D", "line_id": "l2", "mistakes": 1, "completed": true }
```

- `id` works as it does for attempts.
- `mistakes` is how many wrong moves he played in the drill.
- The app also sends `id`, as with an attempt.
- `completed` is true when he played the line to its end; the app sends only those, and the backend counts only those in `drills` and `drilled_lines`.

Returns `200 { "ok": true }`.

- An unknown `lesson_id` gets `404` with `not_found`, and a `line_id` that is not in the lesson gets `400` with `bad_request`.
- The app queues results it could not post and sends them later, dropping one the backend refused with `404` or `400`, as for attempts.

### AI games

Two sides play a whole game while the player watches: Claude models on this machine's Claude login, Stockfish at one of its steps, or the player.
The models get no engine and no tools, only the position, the moves so far and the legal moves.
A game between two others is about no player, and everyone here has the same ones.
A game that a player sits in is only theirs: for anybody else it is not in the list, and its `id` gets `404`.
Finished games also come from `ai-games/` in the repository, and those are read the same way.

An `AiGame`:

```json
{
  "id": "2026-12-22-opus-5-5-vs-opus-5-6",
  "status": "done",
  "white": { "id": "claude-opus-5-5", "name": "Opus 5.5", "accuracy": 88.7, "labels": { "Best": 29, "Blunder": 1 }, "refused": 0 },
  "black": { "id": "claude-opus-5-6", "name": "Opus 5.6", "accuracy": 94.1, "labels": { "Best": 37, "Mistake": 1 }, "refused": 0 },
  "effort": "medium",
  "max_moves": 120,
  "max_minutes": 60,
  "minutes": 11.0,
  "started_at": "2026-12-22T14:16:44Z",
  "start_fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  "from": null,
  "thinking": null,
  "pause": null,
  "result": "0-1",
  "ended_by": "checkmate",
  "reviewed": 120,
  "turning_ply": 67,
  "analysis": { "engine": "stockfish@19.0.1 lite-single", "depth": 18, "start_cp": 30 },
  "moves": [
    { "ply": 67, "san": "g3", "uci": "g2g3", "said": "I break up Black's f4 and h4 pawns.", "seconds": 16.0, "refused": [],
      "label": "Blunder", "eval_cp": -605, "best": "Kg1", "comment": "Lets Black win a pawn." }
  ],
  "pgn": "..."
}
```

- `status` is one of:
  - `playing`: a side is thinking, and `thinking` is `{ "color": "white", "since": "2026-12-22T14:16:44Z" }`.
  - `your_move`: the game waits for the player, who has the side to move.
  - `paused`: nothing runs.
    `pause` is `{ "why": "asked", "message": "..." }`, where `why` is `asked` (somebody paused it), `restarted` (ChessBrain was closed in the middle) or `trouble` (a side did not answer, such as when the Claude plan has reached its limit), and `message` is safe to show.
  - `reviewing`: the game is over and Stockfish is looking at the moves; `reviewed` counts the ones it has done.
  - `done`: every move has its label.
- A side's `id` is one from `GET /api/ai-players`, and its `name` is what to show.
  `accuracy` goes by the same rule as that of a [`GameSummary`](#gamesummary), also in a game that was reviewed before there was that rule.
  It is `null` and `labels` is empty until the game is `done`, and `refused` counts the illegal moves it tried.
- `said` is the side's own reason in one sentence, written before Stockfish saw the move, so it can be wrong.
  It is empty for Stockfish and for the player.
- `label`, `eval_cp` (White's view), `best` and `comment` are Stockfish's and are there only when the game is `done`.
  `start_cp` is the same for the position before the first move, and is missing in games that were reviewed before 24 December 2026.
  Until then the app can let the browser's Stockfish look at the position on screen; the models never see that.
- `refused` on a move holds the illegal moves the side tried first.
  A side that names no legal move three times in one turn loses, with `ended_by` `no legal move given`.
- `seconds` is how long the side thought, and `null` for the player.
  `minutes` is all of it together.
- `max_moves` (for each side, counted from where this game began) and `max_minutes` (of thinking, both sides together) end the game with `result` `*`, and Stockfish reviews what was played.
- With a `start_fen` where Black is to move, odd plies are Black's: take the colour from the position, not from `ply`.
- `result` is `1-0`, `0-1`, `1/2-1/2` or `*`, and `null` until the game is over.
  `ended_by` says how in a few words.
- `start_fen` is where the moves start.
  `from` is `{ "id": "...", "ply": 37 }` for a game that goes on from another one, whose first 37 moves it then has as its own.
- `turning_ply` is the loser's costliest move, and `null` without a loser or a review.

Every move is kept as it is made, so a restart of the server loses at most the move that was being thought about.
The game then waits as `paused` until somebody resumes it, because it uses the Claude plan.

To ask the coach about a position, send the board as for any question, with the game's `id` as `game.game_id` and the moves played as `game.ply`.
The coach then knows which game it is, and reads what the sides said with its tool `read_ai_game`.
It cannot start a game.

### GET /api/ai-players

What a game can be started with.

```json
{
  "can_start": true,
  "why_not": null,
  "players": [
    { "id": "claude-opus-5-6", "name": "Opus 5.6", "kind": "claude" },
    { "id": "stockfish-3", "name": "Stockfish, step 3", "kind": "stockfish" },
    { "id": "you", "name": "You", "kind": "you" }
  ],
  "efforts": ["low", "medium", "high"],
  "defaults": { "white": "claude-opus-5-5", "black": "claude-opus-5-6", "effort": "medium", "max_moves": 120, "max_minutes": 60 }
}
```

- `can_start` is `false` on the hosted copy, always, and wherever `CHESS_COACH_AI_GAMES=0` is set; `why_not` is then a sentence to show.
  Every `POST` below answers `503` with `unavailable` there, and games can still be read.

### GET /api/ai-games

Returns `{ "games": [AiGame, ...], "running": "aigame_01JFZ3M0XK" }`, newest first, each without `moves` and `pgn`, and with four more fields.
`plies` is how many moves were made, `board` is the `Picture` of the last position, and `turning_move` is the name of the move at `turning_ply`, such as `34.g3`, or `null` when that is `null`.
`graph` is how it went, `{ "win": [52, 49, ...], "turned": 67 }`: White's chance to win after every move, 0 to 100, and the `turning_ply`; it is `null` until the game is `done`.
`running` is the id of the one that is `playing`, or `null`.

### POST /api/ai-games

Starts a game and returns it.

```json
{ "white": "claude-opus-5-5", "black": "claude-opus-5-6", "effort": "medium", "max_moves": 120, "max_minutes": 60 }
```

- `effort`, `max_moves` (1 to 200) and `max_minutes` (1 to 180) are optional.
- `fen` starts from that position.
- `from` with `{ "id": "...", "ply": 37 }` goes on from the position after that many moves of another AI game, in any status.
  To take over a side, name `you` for it and keep the other side as it was, or give the other side to somebody else.
  The first game stays as it is.
- One game plays at a time: `409` with `conflict` while another is `playing`.
- `400` with `bad_request` for a side that is not in `GET /api/ai-players`, for `you` on both sides, for a position that is not legal or where the game is over, and for `fen` together with `from`.

### GET /api/ai-games/{id}

Returns the `AiGame`, or `404`.
While it is `playing` or `reviewing`, ask again every second or two.

### POST /api/ai-games/{id}/pause

Stops the side that is thinking; what it had not finished is dropped.
Returns the `AiGame`, as it is when there was nothing to pause.

### POST /api/ai-games/{id}/resume

Goes on with a `paused` game and returns it.
`409` with `conflict` while another game is `playing`, and `400` when the game is not `paused`.

### POST /api/ai-games/{id}/stop

Ends a game that is not over, with `result` `*` and `ended_by` `stopped`, and has Stockfish review it.
Returns the `AiGame`.

### POST /api/ai-games/{id}/moves

The player's move, in a game where they have a side: `{ "move": "e2e4", "seen": 12 }`, in UCI or SAN.
`seen` is optional and is how many moves the player's board shows.
When the game has a different number, nothing is played and the answer is `409` with `moved_on`: read the game again.
Returns the `AiGame` with the other side thinking.
`400` when it is not the player's turn or the move is not legal, and `409` with `conflict` while another game is `playing`.

### GET /api/games

Query: `outcome` (`won`, `lost`, `drew`), `time_class` (`rapid`, `blitz`, `bullet`, `daily` or `all`, default the player's own), `q`, `yours` (default `true`), `analysed` (`true` or `false`, default both), `sort` (`played`, `opponent`, `opening` or `accuracy`, default `played`), `order` (`asc` or `desc`, default `desc`), `limit` (1 to 100, default 20) and `offset`.
Returns `{ "games": [GameSummary, ...], "total": 231, "player": "Alex", "newest_game": "...", "waiting": 2, "fetched_at": "..." }`, newest first unless `sort` and `order` say otherwise.
Games that have nothing to sort by, such as the accuracy of one that is not analysed, are at the end in both orders, and those that are equal are newest first.
Each game here has one field more than a `GameSummary`: `graph` is how it went, `{ "win": [50, 53, ...], "turned": 25 }`, with the player's chance to win after every move, 0 to 100, and the move that turned it or `null`.
It is `null` for a game that is not analysed.
`q` is what somebody types to find a game, up to 100 characters, such as `sicilian lost december`.

- It looks through every game that is here, analysed or not, and with `q` the default of `time_class` is `all`.
- Every word has to fit: a part of the opponent's username or of the opening's name, or the start of a result (`won`, `win`, `lost`, `loss`, `drew`, `draw`), of a kind of game, or of a date in the player's time zone (`2026-12-20`, `2026-12`, `2026`, `december` or `dec`, and `20` for the day).
- Capitals, accents, hyphens and apostrophes make no difference, nor does `defence` for `defense`.
- `total` is how many games fit, so an app that shows fewer can say so.
- It cannot find what is not here: of a player who was added in the app, only the newest games are fetched.
- It does not look inside games, so a move or a mistake finds nothing.

With `yours=false` it is the games of others that were pasted and kept, and none of the player's own.
`q` then looks in the names of both players.

`waiting` is how many rapid games are not analysed and are either newer than the newest analysed rapid game or from the last 7 days, and `fetched_at` is when the player's site was last asked.

### GET /api/games/{id}

Returns the `GameReview`, or `404` when it is neither one of the player's games nor one that they pasted.
A game that was kept by `POST /api/games` is there at once, not analysed yet.

### POST /api/games/read

Reads a game that was pasted: a PGN, or the address of a game on Chess.com or Lichess.
Nothing is stored, so the app can put it on the board at once.
Request: `{ "text": "...", "whose": null }`, with up to 200,000 characters.

```json
{
  "id": null,
  "from": "pgn",
  "white": "Alex",
  "black": "Sam",
  "result": "1-0",
  "date": "2026.12.20",
  "event": "Club night",
  "time_control": null,
  "yours": null,
  "start_fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  "fen": "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
  "moves": [{ "uci": "e2e4", "san": "e4" }],
  "pgn": "...",
  "more": 0
}
```

- `id` is filled when the game was played with the player's own account, and the app opens its review instead.
  When `GET /api/games/{id}` answers `404` the game is not here, because only the newest ones are fetched or because it is newer than the last fetch: keep it with `POST /api/games`, under the same `id`.
- `from` is `pgn`, `chess.com` or `lichess`.
- `yours` is `white` or `black` when the player's username is on that side, and `null` otherwise.
- `more` is how many further games were in the text; only the first is read.
- Header values that are missing or `?` are `null`.
- Chess.com's public interface cannot look a game up by its address.
  One of the player's own recent games is found, and with `whose`, one player's Chess.com username, one of that player's games of the last three months.
  Any other gets `404` with `not_found` and a message that says how to copy the PGN on Chess.com.
- The symbols of the pieces (♘f3), `×`, `½` and a long dash in castling or in the result are read as `N`, `x`, `1/2` and `-`, but not in the headers.
  So are the letters for the pieces in German, Dutch, French, Spanish, Italian, Portuguese and Polish (Sf3), when all the moves can be played with them.
- What cannot be read gets `400` with `bad_request` and a message that says where, such as "Move 14 for Black, Nxd7, cannot be played there."
  So does a word that is a move, or a part of one, with a slip in it or in a notation that is not known: "Move 2 for Black, Nf9, cannot be read."
  Such a word is not left out while the rest is played.
  Other words between the moves are passed over, and so is one that only looks like a move when the numbers of the moves fit without it.

### POST /api/games

Keeps a game that was read, and starts the job that analyses it.
Request: `{ "pgn": "...", "side": "white", "yours": true, "result": null }`, with the `pgn` from `read`.
Returns `{ "id": "pgn3f9a1c22b7d0", "job": Job }`.

- `side` is whose eyes the review is written for.
- `yours` says whether the player played it.
  Only then is it among their games and counts for their mistakes, puzzles and progress; any other is listed with `yours=false` and changes nothing else.
- `result` is `1-0`, `0-1` or `1/2-1/2`, and is only looked at when `read` gave `null`: then the app asks how the game ended, because without it the answer is `400`.
- A game from the player's own account goes by the `id` that it has with their other games, and is only kept when it is not among them.
  `side` and `yours` are then what the game says itself, and the site's own copy takes its place once it is fetched.
- The same game kept again is the same `id`, with the newest `side` and `yours`.
  When `side` or `yours` changed, it is analysed again, and a job that still goes by the old answer is stopped.
- Only standard chess can be kept, or the answer is `400`.
  It can begin from a set-up position.
- The hosted copy answers `503` with `unavailable`.

### POST /api/games/{id}/try

Another try at one move of a reviewed game.
Body: `{ "ply": 48, "move": "h4g5" }`, where `move` is UCI or SAN and is played from the `fen_before` of that ply.

```json
{
  "san": "Qg5",
  "uci": "h4g5",
  "fen": "2kr1r2/ppp2p2/3p4/N5qp/4Pp2/2QP4/P5P1/5RK1 w - - 4 25",
  "label": "Best",
  "mark": null,
  "brilliant": null,
  "eval_cp": -576,
  "comment": "You keep the advantage.",
  "reply_line": [{ "uci": "d3d4", "san": "d4", "says": "They play the pawn to d4.", "attacks": [] }],
  "played": false
}
```

- `label`, `mark`, `brilliant`, `eval_cp`, `comment` and `reply_line` mean what they do on a `ReviewMove`.
- `played` is true when it is the move from the game.
- The move from the game and Stockfish's choice are answered from the stored analysis; any other move is searched to depth 18, which takes a second or so, and to depth 22 with few pieces left, or 26 with pawns only.
- An illegal move or a ply without an analysed move gets `400` with `bad_request`.

### POST /api/wrong-move

What a wrong answer to a puzzle runs into, for a player who is still looking for the right one.
Body: `{ "fen": "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3", "move": "h5e5" }`, where `fen` is the position the move was played in and `move` is UCI or SAN.
`lead_in` (UCI) and `fen_before_lead_in` are optional and go together, as in `POST /api/brilliant/why`: the other side's last move, and the position before it.
Send them whenever they are known, because a piece that was just taken and not taken back is only counted with them.

```json
{
  "uci": "h5e5",
  "san": "Qxe5+",
  "fen": "r1bqkbnr/pppp1ppp/2n5/4Q3/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 0 3",
  "label": "Blunder",
  "win_before": 46.8,
  "win_after": 5.2,
  "comment": "Lets them win a queen for a pawn: the knight on c6 guarded e5. Your win chance would be 5%.",
  "why": "Lets them win a queen for a pawn: the knight on c6 guarded e5.",
  "line": [
    { "uci": "h5e5", "san": "Qxe5+", "says": "Your queen takes their pawn on e5, with check.", "attacks": [] },
    { "uci": "c6e5", "san": "Nxe5", "says": "They get a queen for their pawn.", "attacks": [] }
  ]
}
```

- When there was a mate in five moves or less, `comment` says that first: "That takes a bishop. There was checkmate."
- What a pawn became is new and was not taken, here and wherever a sentence says what is won: "Lets them win a new queen."
- `why` is the reason for the fall alone, for an app that says the two chances itself, and `null` when there is none to give.
  Then `comment` only says how bad the move is ("Turns a good game into a bad one.").
- The reason is what weighs more: what the wrong move loses or allows, or what it leaves undone.
  - "Lets them win a rook, starting with 13.Nxe4."
  - "Leaves you a knight and a pawn down.", when their last move took something that the right move wins back.
    It counts everything on the board at the end of the damage.
    "Does not get your queen back." says it where such a count would tell of more than that piece.
  - "Lets their bishop get away.", when more than one move could take such a piece, and otherwise "There was a piece to win." or "a pawn", "material" and "more".
  - A pawn or two are no reason for a fall that is too large for them, unless there are few pieces left.
  - Behind a fall of 20 points or more, what the reply attacks is a reason only when it threatens mate or attacks two pieces.
- Nothing names Stockfish's choice, its square or its piece, and `line` stops before the player would play that choice a move later.
- `line` starts with the move itself, from the position in the request, and goes on until the damage is done: to the mate when it is five moves away or less, to the last capture that matters, or only to the reply when nothing is lost at once.
  Where the reason is what the move leaves undone, it is still the best that the other side has.
- `fen` is the position after the move, `says` and `attacks` mean what they do on a `ReviewMove`, and the win chances are those of the side that moved.
- `label` is `Inaccuracy`, `Mistake` or `Blunder`, and `null` for a move that is sound but is not the answer.
  A puzzle is checked with another search than this one, so close to its limit it can refuse a move that this one likes, and nothing that was refused is called good.
  `comment` then says that there is a better one, and `line` has only the move itself, because there is nothing bad to show.
- A position in one of the analysed games is answered from there, and any other is searched to depth 18, which takes a few seconds.
  With few pieces left it is depth 22, or 26 with pawns only, and always a new search.
  Each of the two searches, before the move and after it, stops after 2.5 seconds at the latest.
- `comment` ends with what it comes to, the player's win chance, and with no number for a player of the level `new`.
- An illegal move or position, or one where the game is over, gets `400` with `bad_request`.

### GET /api/jobs

Returns `{ "jobs": [Job, ...] }`: the ones queued or running, `labels` among them.

### POST /api/jobs

Request: `{ "kind": "refresh", "days": 7 }`, `{ "kind": "game", "game": "https://www.chess.com/game/live/143211223344" }` or `{ "kind": "first" }`.
`game` is an address on Chess.com or Lichess, or an id.
`first` carries on with a new player's first games when that job failed or was cut short.
A player without an account gets `400` for `refresh` and `first`, and on the hosted copy, where no game can be pasted, for `game` too.
Returns the `Job` at once.
Asking for work that is already queued or running returns the same job.
On the hosted copy the work is queued for the owner's computer.

On the player's own computer a `refresh` analyses every game of their `time_class` from the last `days` days that is not analysed yet, with no rest between two and no limit on the games that wait.
The rest of this list is about the hosted copy.

- A `refresh` that was `done` less than 10 minutes ago is returned as it is, and no other is started, unless the player's `time_class` is another one by now.
  The app then says that everything is up to date.
  After one that `failed`, asking again starts another at once.
  On the hosted copy the app asks for one by itself when it is opened and `fetched_at` is over an hour old, for a player with `added_here` and an account, and says nothing when that fails.
  The computer does so every night for everyone who was here in the last 14 days.
- A `refresh` fetches what is new and analyses those of the newest 3 games of the player's `time_class` that are not analysed yet, however far back `days` goes.
  While fewer than the 20 games of that kind are analysed that `GET /api/progress` calls `games_needed`, and there are others, the same job goes on with the newest of those, at most 10 in one turn, until 20 are or none is left.
  Before each of these turns it waits behind everybody's first game and the games that somebody asked for, as a later part of a `first` does, and it does not fetch again.
  When it has waited so for 10 minutes and is asked for once more, it begins by looking for new games again.
  While the player's `first` is `queued` or `running`, the further games are left to that.
  Any other game is analysed when it is asked for with `game`.
- The `step` of a `refresh` at its end says how many games came in, such as "4 more games came in.".
  When none did it is "There are no new games.", or "There are no new games, but 20 of your rapid games are ready now." when it has analysed some.
- When none of the player's games is analysed yet, a `refresh` sets `time_class` to what they play most, as a `first` does, and one that they have chosen stays.
- One player can have 10 games waiting: another `game` gets `400` with `bad_request`.
  The first 5 that they ask for in 24 hours go before other people's later parts, and any more go last.
- A `first` that failed before its first game was ready gets `429` with `too_many` and `retry_at` while too many people wait for theirs, as adding a player does.
- A player from the settings gets `503` with `unavailable` and a message that says where their games are fetched.

### GET /api/jobs/{id}

Returns the `Job`.

### POST /api/training-sets

Builds a puzzle set by rule, without the coach, and returns its `PuzzleSetSummary`.
Request, every field optional:

```json
{ "count": 10, "pattern": "missed_mate", "theme": null, "source": "mix", "harder": 0, "just_seen": { "game_id": "143211223344", "ply": 13 } }
```

- `pattern` is a kind of mistake from `GET /api/training-options`, and `theme` a Lichess theme name.
- `mixed` is `true` for a set in which only half of the puzzles have the `theme` and the others turn on something else of the same level, so that finding out what to look for is part of each.
  The set is then called "Mixed puzzles" unless it gets a `title`, and its `rationale` says that half of it is on one idea and not on which.
- `opening` is an opening of the puzzle library, as `puzzles` in `GET /api/encyclopedia/{topic}/{note}` gives it, for puzzles from that opening.
- `count` is 1 to 50.
- `title` is what the set is called, up to 80 characters, in place of a name from what is in it.
- A theme that names a trick, such as `fork` or `mateIn2`, never brings a position from the player's games where that trick is the thing to avoid.
- `source` is `mix` (up to half from the player's games, or more when the library has too few), `mine` or `library`.
- `harder` moves the library rating band by 200 points a step, from -2 to 2.
- `level` is one of the `levels` of `GET /api/brilliant`, and takes that level's ratings in place of the player's own.
- `brilliant` is `any` or a `kind` of `Brilliant`, for puzzles whose answer is a brilliant move.
- `again` is `true` for a set of only the puzzles that are due to come back, see below.
- `just_seen` is a move of one of the player's games that they have just looked at, such as the position on the home page.
  The set leaves out the puzzles from that move, unless nothing else fits.
- `first` is the id of the puzzle to begin with, for when the player already has its position in front of them.
  With it, a set of the same name and length that begins with that puzzle is returned as it is while none of its puzzles has been done.
- `go_on` is `true` for what is begun again from the same place, such as a step of the path.
  The newest set of the same name is then returned when it is not longer than the one asked for and has puzzles left.
- `endless` is `true` for practice without an end, see below; it goes with `theme`, `brilliant`, `source` and `level`.
- A set goes from easier to harder, does not ask for the same idea twice in a row when it can help it, and leaves out the library puzzles the player has tried before.
- A puzzle that went wrong comes back: it is due the next day, and then 3, 7 and 21 days after each time it is solved first try.
  It is due from 4 in the morning of that day on, in the player's time zone, and what was done before 4 belongs to the day before.
  After the fourth time it is done with, and a wrong answer on the way starts it over.
  A good move that is not the answer is not wrong; on a puzzle that was due it means the same wait again.
  Up to one in five puzzles of a set are due ones that fit what was asked for, and the `rationale` says how many.
- A set can hold fewer puzzles than asked for when fewer fit; when none fit the answer is `400`.
- `{ "game_id": "143211223344", "ply": 13 }` instead makes a set of the puzzles from that one move, and without `ply` of the puzzles from the whole game, or returns the one made before.
  It gets `404` with `not_found` when there is no such game or no puzzle from it.

Practice without an end is a set with `endless: true` that begins with one puzzle.
Asking for the same practice again on the same day returns the one there is.

### POST /api/puzzle-sets/{id}/more

The next puzzles of a set that is `endless`.
Request: `{ "have": 5 }`, how many of its puzzles the app has.
Returns `{ "puzzles": [Puzzle] }` with those after them, and adds one to the set first when there are none.

- Post the attempt at the last puzzle before asking, because the next one is chosen by how the ones before it went: 40 rating points harder after one that was solved at the first try, and 100 easier after one that went wrong.
  After a good move that is not the answer it is as hard as the last one.
- Every fifth puzzle is one that is due to come back, when there is one, and with the source `mix` every third is from the player's own games.
- Asking twice for the same puzzle returns the same one, so two windows stay together.
- A set that is not endless gets `404` with `not_found`, and `400` means that there is no other puzzle like that.

### GET /api/training-options

```json
{
  "patterns": [{ "pattern": "missed_mate", "title": "Missed a forced mate", "meaning": "..." }],
  "again": { "due": 4, "first": Start, "next_at": "2026-12-24T20:00:00Z", "after_days": 1 }
}
```

- `again.due` is how many puzzles that went wrong are due to come back now, and `next_at` when the next one after those is, or `null`.
  `first` is the one that has waited longest, a `Start` as in `GET /api/training-starts`, or `null`.
  `after_days` is how many days after a puzzle went wrong it comes back for the first time, in days that begin at 4 in the morning.

### GET /api/training-starts

A position to begin with for each idea and each kind of brilliant move, with `?level=` one of the `levels` of `GET /api/brilliant`, or for the player's own level.

```json
{
  "kinds": { "queen": Start },
  "themes": { "fork": { "puzzle_id": "lichess:00sHx", "fen": "...", "orientation": "white", "rating": 1523, "last_move": "g2f3" } }
}
```

- A `Start` is a puzzle that the player has not tried, without anything of its answer.
  `last_move` is the move that led to the position, or `null`.
- It stays the same all day, until the player has tried it.
- The brilliant move of the day is never among them.
- To solve it, make a set with it as `first`: the player can have made their move on the position by then.
- A kind or an idea that has no puzzle at this level is left out, and without the puzzle library both are empty.

### GET /api/brilliant

What the Brilliant section shows.

```json
{
  "rule": ["It gives something up on purpose.", "It is clearly the best move, and it works against the best defence.", "The game was not won anyway."],
  "kinds": [{ "kind": "queen", "title": "Queen sacrifice", "meaning": "The queen can be taken, and it works anyway.", "count": 41234 }],
  "levels": [{ "level": "club", "low": 1200, "high": 1699, "count": 61234, "kinds": { "queen": 9876, "quiet": 5432 } }],
  "level": "club",
  "today": {
    "date": "2026-12-23",
    "puzzle_id": "lichess:00sHx",
    "fen": "rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5",
    "orientation": "white",
    "rating": 1523,
    "last_move": "g7g6",
    "set_id": null,
    "result": null
  },
  "tried": 20,
  "solved_first_try": 12,
  "mine": {
    "found": { "count": 14, "moves": [BrilliantMove] },
    "missed": { "count": 61, "moves": [BrilliantMove] },
    "to_solve": { "count": 10, "first": Start }
  }
}
```

- `kinds` and `levels` count the puzzles of the library, in the order to show them.
  `low` and `high` are Lichess puzzle ratings, which run higher than game ratings.
  Start a set with `POST /api/training-sets` and `{ "brilliant": "queen", "level": "club" }`.
- `level` is the one to choose first for this player.
- `today` is the brilliant move of the day at the player's level, in their time zone: a `Start`, as in `GET /api/training-starts`.
  `set_id` is its set once it was started, and `result` is `solved`, `good`, `failed`, `skipped` or `null`, from their first try at it.
  It is `null` when the puzzle library is not installed.
- `tried` and `solved_first_try` count the puzzles with a brilliant answer that the player has tried, each once, by the first try, without those that ended with another good move.
- `mine` has the newest 12 of each kind from the player's analysed games: `found` are brilliant moves they played, and `missed` ones they could have played.
  `to_solve` is what a set with `{ "brilliant": "any", "source": "mine", "count": 10 }` would have now: how many puzzles, and the one it begins with, or 0 and `null`.
  Not every missed move is a puzzle, and those that were solved are not asked again, so it is often less than `missed.count`.

### POST /api/brilliant/today

Starts the brilliant move of the day, or finds it when it was started.
Returns the `PuzzleSetSummary` of a set with that one puzzle.
Without the puzzle library the answer is `503` with `unavailable`.

### POST /api/brilliant/why

Whether a move is brilliant, why it works, and what happens when the piece is taken and when it is not.
Body: `{ "fen": "rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5", "move": "Nxe5", "lead_in": "g7g6", "fen_before_lead_in": "rn1qkbnr/ppp2ppp/3p4/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 3 4" }`, with `move` in UCI or SAN.
`lead_in` (UCI) and `fen_before_lead_in` are optional and go together: send them when a `Puzzle` or a `BrilliantMove` has them, because taking back is not the same as taking.

```json
{
  "uci": "f3e5",
  "san": "Nxe5",
  "fen": "rn1qkbnr/ppp2p1p/3p2p1/4N3/2B1P1b1/2N5/PPPP1PPP/R1BQK2R b KQkq - 0 5",
  "brilliant": Brilliant,
  "comment": "Nxe5 leaves the queen on d1 to be taken, and it works whether they take it or not.",
  "if_taken": [
    {
      "uci": "g4d1",
      "san": "Bxd1",
      "comment": "If their bishop takes the queen, you mate in 2.",
      "line": [
        { "uci": "g4d1", "san": "Bxd1", "says": "The bishop takes your queen on d1.", "attacks": [] },
        { "uci": "c4f7", "san": "Bxf7+", "says": "Your bishop takes their pawn on f7, with check.", "attacks": [] },
        { "uci": "e8e7", "san": "Ke7", "says": "They have to answer the check first.", "attacks": [] },
        { "uci": "c3d5", "san": "Nd5#", "says": "Checkmate. You win.", "attacks": [] }
      ]
    }
  ],
  "if_refused": {
    "uci": "d6e5",
    "san": "dxe5",
    "comment": "If they leave the queen alone, you win a bishop and a pawn for a knight.",
    "line": [
      { "uci": "d6e5", "san": "dxe5", "says": "The pawn takes your knight on e5.", "attacks": [] },
      { "uci": "d1g4", "san": "Qxg4", "says": "Your queen takes their bishop on g4.", "attacks": [] }
    ]
  }
}
```

- `if_taken` has every way to take the piece, the best one for the other side first, at most 4.
- `if_refused` is their best move that does not take it, and `null` when every legal move takes it.
- `line` starts with their move, from the `fen` of the answer, and goes on until the point is made.
  `says` and `attacks` mean what they do on a `ReviewMove`, said to the side that played the move.
- When the move is not brilliant, `brilliant` is `null`, `comment` says which part of the rule it fails, `if_taken` is empty and `if_refused` is `null`.
- Stockfish looks to depth 18, and to depth 26 before the answer says no, because some sacrifices look like a draw, or lost, until then.
  It also looks to depth 26 at a reply that seems to leave the player much less than the move is worth.
- It takes Stockfish a few seconds, and up to 8 for each deeper look, so ask for it when the player opens the explanation.
- An illegal move or position, or one where the game is over, gets `400` with `bad_request`.

### GET /api/progress

```json
{
  "analysed_games": 12,
  "games_needed": 20,
  "mistakes": [
    {
      "pattern": "missed_mate",
      "title": "Missed a forced mate",
      "meaning": "Stockfish had a forced mate for you.",
      "count": 3,
      "games": 2,
      "points_lost": 1.4,
      "share_of_loss": 0.21,
      "often": [{ "context": "while_ahead", "count": 2 }],
      "newest": { "game_id": "143211223344", "ply": 13 },
      "board": Picture
    }
  ],
  "trend": {
    "pattern": "missed_mate",
    "title": "Missed a forced mate",
    "games_needed": 20,
    "analysed": 12,
    "recent": null,
    "previous": null
  },
  "time_class": "rapid",
  "over_time": {
    "games_each": 20,
    "blocks": [
      { "from": "2026-11-02T10:00:00Z", "to": "2026-11-20T10:00:00Z", "games": 20, "accuracy": 72.6, "margin": 3.8,
        "mistakes_per_game": 3.2, "affected": 9 },
      { "from": "2026-11-21T10:00:00Z", "to": "2026-12-19T10:00:00Z", "games": 20, "accuracy": 75.2, "margin": 3.4,
        "mistakes_per_game": 2.7, "affected": 6 }
    ],
    "change": "unclear",
    "says": "Your last 20 games were 2.6 points more accurate than the 20 before. That is within what chance does."
  },
  "games": [
    { "id": "143211223344", "ended_at": "2026-12-19T10:00:00Z", "accuracy": 77.8, "outcome": "won" }
  ],
  "beginnings": [
    { "color": "white", "moves": "1.e4 e5 2.Nf3", "name": "King's Knight Opening", "games": 120,
      "won": 60, "drew": 6, "lost": 54, "board": Picture }
  ],
  "lost_in": {
    "games": 6,
    "parts": [
      { "phase": "opening", "games": 1, "newest": { "game_id": "143211223344", "ply": 13 } },
      { "phase": "middlegame", "games": 5, "newest": { "game_id": "143211223355", "ply": 41 } },
      { "phase": "endgame", "games": 0, "newest": null }
    ]
  },
  "puzzles": {
    "tried": 64,
    "first_try": 38,
    "rate": 0.59,
    "good": 3,
    "enough": 10,
    "themes": [{ "theme": "fork", "title": "Fork", "tried": 12, "first_try": 5, "rate": 0.42 }]
  },
  "lessons": {
    "lines": 9,
    "learned": 4,
    "due": [{ "lesson_id": "lesson_01JFZ3M0XK", "title": "The Vienna Gambit", "line_id": "l2", "name": "Main line",
              "last_at": "2026-12-12T03:15:00Z", "last_mistakes": 1 }],
    "next_due_at": "2026-12-27T03:15:00Z"
  },
  "days_in_a_row": 2
}
```

- `over_time` cuts the analysed games into groups of `games_each`, counted back from the newest, at most six, oldest first; games that do not fill a group are left out, so `blocks` is empty below 20 games.
  `accuracy` is the average of the accuracy of these games, each by the rule of a [`GameSummary`](#gamesummary), and `margin` is half of its 95% range.
  `affected` is how many of the games have the mistake named in `trend`.
  `change` is `better`, `worse` or `unclear`, from the accuracy of the last two groups, and `null` with fewer than two.
  It is `better` or `worse` only when the difference is more than chance would explain nineteen times in twenty; `says` puts it in one or two sentences, and the app claims no more than that.
- `games` are the analysed games one by one, oldest first, at most the newest 400.
- `beginnings` are the first moves the player meets most, at most four with White and then four with Black, two moves for their games as Black and three as White, each with at least ten games.
  They count every game of the `time_class`, analysed or not, and `name` is `null` where the opening book has none.
- `lost_in` says in which part of the game the analysed games that were lost were decided, by the move that turned them, and `newest` is that move in the newest of them.
- `puzzles` counts each puzzle once, by its first attempt; skipped ones are left out.
  `good` counts those that ended with a good move which is not the answer, and they are in none of the other numbers.
  `rate` is `null` below `enough` puzzles, for all of them and for each theme, and the app then shows the count alone.
  `themes` has the ones tried most, at most 12, and leaves out those that only say how long a puzzle is, how much the answer wins or where it comes from.
- `lessons` is about the lines of the opening lessons.
  A line is learned when its last drill had no mistakes.
  It is due again 1, 3, 7, 16, 35 and then every 75 days after that drill, one step for each day it was drilled without a mistake since the last mistake; a line whose last drill had mistakes is due the next day.
  `due` is the longest waiting first, and lines that were never drilled are not in it.
  `next_due_at` is when the next of the others is due, or `null`.
- `days_in_a_row` counts days in the player's time zone with a finished puzzle, a drill, a practice game or a question to the coach, back from today, or from yesterday when there is nothing today yet.
  It is there to look back on: the app shows it from 2 up, and never warns that it could end.
- `mistakes` is sorted by `points_lost`, and `games` counts distinct games, so it can be put over `analysed_games`.
  `newest` is the move with this mistake in the newest game that has one, the costliest of them there, and `board` is the position after it, with that move as `last_move`.
- `trend.recent` and `trend.previous` are `{ "games": 20, "affected": 7 }` for the last 20 games and the 20 before them, and `null` until that many are analysed.
  The app must not claim a change from one group.
- Below `games_needed` analysed games everything here is a first hint and not a settled pattern, and the app says so.

### GET /api/path

What this player could learn next, and where they stand.
It is worked out at every request from what is stored: lessons on the board, puzzle attempts, games against Stockfish, and the mistakes in their own analysed games.
No model has a part in it, and the coach's tool `whats_next` reads the same, so the screen and the coach give the same answer.

```json
{
  "level": "beginner",
  "kind": "path",
  "title": "Stop losing pieces",
  "says": "You know 2 of these 12 steps.",
  "now": "fork",
  "taught": ["first-steps/1-pawn", "tactics/fork"],
  "steps": [PathStep, ...]
}
```

- `level` is the level the path is for.
  It is the player's own, or the next one up when they know or have skipped every step of theirs.
- `kind` is `path`, or `desk` for a `master`: ways of working with no order, where `now` is `null` and every step is `open`.
- `says` is one true sentence about where they stand, for the head of the page.
- `now` is the id of the step to offer, with its button, or `null` when there is nothing to do before tomorrow; `says` then says so.
- `taught` has the ids of all notes whose lesson was gone through to the end, however long ago.
- `steps` are in the order to take them.
  Someone with 20 analysed games or more gets, from `beginner` up, the steps first that cost them most in their own games.
  Steps that need what the player does not have, such as games of their own, are left out.

A `PathStep`:

```json
{
  "id": "fork",
  "title": "Two at once",
  "can": "Attack two things with one move, and see it when they can.",
  "minutes": 10,
  "state": "going",
  "skipped": false,
  "why": "18 of your last 60 analysed games had a fork you missed or allowed.",
  "progress": "6 of your last 10 right at the first try. It takes 8, on two different days.",
  "next": 1,
  "do": [
    { "kind": "walk", "label": "The lesson: Fork", "done": true, "start": { "note": "tactics/fork", "how": "together" } },
    { "kind": "puzzles", "label": "8 easier puzzles: Fork", "done": false,
      "start": { "count": 8, "theme": "fork", "level": "new", "source": "library", "go_on": true } }
  ],
  "notes": [{ "id": "tactics/fork", "title": "Fork" }],
  "board": Picture
}
```

- `can` is what the player can do after it.
- `state` is `open` (not begun), `going`, `known` (done without help on two different days, or whatever the step asks for) or `shaky` (it was known, and then the last two went wrong or the mistake came back in their games).
  A shaky step is `known` again after two right in a row.
- `skipped` steps keep their state and are never `now`.
- `why` is one sentence on why this step is there, with the player's own numbers when there are any, and `progress` is what they have done and what is missing, or `null` before they begin.
- `do` is what the step opens, in order, and `next` the place in it of the one to offer first, or `null` when enough was done for today.
  Everything in `do` can be started at any time, whatever the state.
  Puzzles that are easier than the easiest of the library are not in it, and a step that has only such puzzles has them at the player's own level.
- `start` has everything to start it with one press, by `kind`:

  | `kind` | What to do with `start` |
  |---|---|
  | `walk` | `POST /api/walks` with it as the body |
  | `puzzles` | `POST /api/training-sets` with it as the body |
  | `play` | Start a game against Stockfish: `{ "title", "fen", "color", "level", "goal" }`, as in `PlayStart`. A `goal` of `queen` is only here: the first to promote a pawn has won, and the game is over |
  | `ask` | `POST /api/chat` with its `message`, as if the player had typed it. Only on a `desk` |

  From `beginner` up the puzzles of the player's own level are `mixed`: half of them are on what the step is about and count for it.
  The `label` does not say what that is, and the `title` is the name of the step.
  Endings, and what somebody new to chess gets, stay on the one theme, and the `label` names it.
- `notes` are notes of the encyclopedia to read beside it.
- `board` is a position that stands for the step: the one before the newest of the player's own mistakes that belongs to it, with the player to move, or one the step shows.
  It is `null` where there is neither, as for a step of puzzles before the player has games.
- How the app sends what was done: puzzles with `POST /api/attempts`, lessons with `/api/walks`, and a game with `PUT /api/practice-games/{id}` below.
  There is nothing else to report, and nothing to mark as done.
  Load the path again after any of them.

### PATCH /api/path/{step}

`{ "skipped": true }` skips a step, and `false` takes it up again.
Returns the whole path, as `GET /api/path` does, or `404` for a step that does not exist.

### PUT /api/practice-games/{id}

Keeps a game against Stockfish that was played on the app's own board, so that the path and the coach know of it.
`id` is chosen by the app, one for each game, up to 80 letters, digits, `_` and `-`; a game the coach set up keeps the `id` of its `PlayStart`.

```json
{ "fen": "4k3/8/8/8/8/8/8/R3K2R w - - 0 1", "color": "white", "level": 10, "moves": ["a1a7", "e8d8"], "resigned": false }
```

- `moves` are all moves from `fen`, by both sides, in UCI.
- Send it when the game is over, and when the player leaves it before that.
  The same `id` again replaces the moves, so a game that goes on later is sent again.
- `resigned` is `true` when the player gave up, and the game then counts as lost.
  Otherwise the result comes from the rules, and a game that is not over has none.

Returns `{ "id": "...", "result": "1-0" }`, with `result` `null` for a game that is not over, `400` for a position or moves that are not legal, or `409` with `conflict` when the `id` belongs to a game from another position or with the other colour.

### GET /api/strength

Which step of Stockfish's strength gives away about as much win chance a move as the player does.

```json
{ "level": 3, "confidence": "fair", "games": 44, "games_needed": 10 }
```

- `level` is 1 to 10 as in [PlayStart](#playstart).
- `games` counts the player's analysed games of the kind they play most.
  With fewer than `games_needed` the step comes from their [`Level`](#level) instead: 1 for `new`, and otherwise the one nearest to what people with that rating give away.
- `confidence` is `null` then, and otherwise says how many steps the 95% range of the player's own average reaches over: `good` is this one only, `fair` is two next to each other, and `low` is more.
- Only moves with a win chance of 10 to 90 before them count, for the player, for the steps and for people.
- The numbers for the steps and for people are in `engine/src/chess_coach/levels.json`, measured by `engine/experiments/strength.py`.
- It is a step to play against and not a rating, and the app must not show one.

### GET /api/steps

The ten steps of Stockfish's strength as an opponent, for the app, which plays them itself in the browser.
They are the same for everybody and need no player, so a first game can be played before anybody is added.
The start scripts ask it as well, to see whether a backend that already runs wants a token: an address about a player says `404` on a new installation before the token is looked at.

```json
{
  "steps": [
    { "step": 1, "depth": 4, "thinks_of": 0.45, "sees": 0.4, "taste": 60 },
    { "step": 4, "depth": 3, "skill": 0 }
  ]
}
```

- All ten are there, from the easiest; `step` is the `level` of a [PlayStart](#playstart).
- A step has either `skill`, Stockfish's own Skill Level at that `depth`, or `thinks_of`, `sees` and `taste`: a beginner, who does not think of every move and overlooks what some of them run into.
  `engine/src/chess_coach/steps.py` has the rules for those, and the app follows them with the same numbers.

### GET /api/encyclopedia

The coach's own chess notes, by topic, to browse.
The same notes answer the coach's questions, so the app and the coach never say different things.

```json
{
  "count": 190,
  "topics": [
    {
      "id": "endgames",
      "title": "Endgames",
      "about": "Endgame technique and the positions worth knowing by heart.",
      "notes": [NoteSummary, ...]
    }
  ]
}
```

A `NoteSummary` is one note without its text:

```json
{
  "id": "endgames/lucena",
  "topic": "endgames",
  "title": "Winning rook endgames: the Lucena position",
  "about": "With your pawn on the seventh rank, your king in front of it and the enemy king cut off, you win by building a bridge.",
  "level": "club",
  "has_board": true,
  "board": Picture
}
```

- `topics` come in the order to show them, and so do the notes of a topic.
- `about` is the note's first sentence.
- `level` says who the note is mostly for: `beginner` (first games), `improver` (about 800 to 1200), `club` (about 1200 to 1800), `expert` (above that) or `everyone`.
- `has_board` says whether the note has something to show on a board, and so whether `POST /api/walks` can teach it.
- `board` is the position that stands for the note in a list, or `null` without one.
  For an opening, and for a board that begins as every game does, it is where the moves of the first board lead, because those all begin alike.
  For any other note it is where the first board starts, which gives no answer away.
- The notes are the same for every player.

#### The first lessons

The first topic, `first-steps` ("From the very beginning"), holds eight short lessons for somebody who has never played.
Its `notes` are in the order to take them, and a screen that shows them as a row uses that order:

| `id` | `title` |
|---|---|
| `first-steps/1-pawn` | The pawn |
| `first-steps/2-rook` | The rook |
| `first-steps/3-bishop` | The bishop |
| `first-steps/4-queen` | The queen |
| `first-steps/5-knight` | The knight |
| `first-steps/6-king` | The king |
| `first-steps/7-check-and-mate` | Check, checkmate and stalemate |
| `first-steps/8-first-game` | Your first game |

- "I have never played" sets the level (`PATCH /api/player` with `{ "level": "new" }`) and starts the first: `POST /api/walks` with `{ "note": "first-steps/1-pawn", "how": "together" }`.
- Every part of such a lesson is one small board with one move to make, and the first step asks for one.
  Its words come from the note, name no square and use no notation.
- The first six are the pieces.
  A lesson is done when `GET /api/walks` has a walk with its id as `note` and `status` `done`, and the next to take is the first that is not.
- At the end of a part the only choice is the next part, at the end of a lesson the next lesson, and at the end of the last a game that goes on from its board.

### GET /api/encyclopedia/search

`q` is a question or a few words, as a person would type them, up to 300 characters.
Misspelt words and everyday names for the pieces are understood ("horse", "sicillian").
`topic` and `level` are optional filters, and `limit` is 1 to 20, 8 by default.

```json
{
  "notes": [NoteSummary, ...],
  "openings": [{ "name": "Caro-Kann Defense: Alien Gambit", "eco": "B15", "moves": [{ "uci": "e2e4", "san": "e4" }, ...] }]
}
```

- `notes` has the best first, and is empty when nothing fits.
- `openings` are at most three named lines of the Lichess opening book whose name was asked for, also those without a note of their own.
  It is empty with a `topic` other than `openings`, and when the book is not installed.

### GET /api/encyclopedia/{topic}/{note}

One note with its boards. A `NoteSummary` plus:

```json
{
  "text": "With your pawn on the seventh rank...",
  "practise": "Play it out against Stockfish until you can win it in under a minute.",
  "boards": [NoteBoard, ...],
  "game": null,
  "opening": null,
  "related": [NoteSummary, ...],
  "puzzles": [{ "title": "Rook endgame", "theme": "rookEndgame", "opening": null, "count": 181234 }],
  "lessons": [LessonSummary, ...]
}
```

- `text` is Markdown without a heading, and `practise` is what to do with the idea, or `null`.
- `game` is `{ "white", "black", "event", "year", "result", "source" }` for a famous game, and `source` is the address of a public page with its moves.
  Its first board has the whole game.
- `opening` is `{ "name", "eco" }` as the opening book names it, or `null`.
  The first board of such a note is the opening's own moves.
- `puzzles` are the puzzle sets that train the note.
  `POST /api/training-sets` with its `theme` or `opening` makes the set, and `count` is how many the library has.
- `lessons` are the player's own lessons on that opening, newest first.
- An id that does not exist gets `404` with `not_found`.

A `NoteBoard` is a position, or a line of moves to play through:

```json
{
  "start_fen": "3K4/3P1k2/8/8/8/8/2r5/4R3 w - - 0 1",
  "moves": [{ "uci": "e1f1", "san": "Rf1+" }, ...],
  "orientation": "white",
  "verdict": "White wins",
  "answer": null,
  "name": null,
  "question": null,
  "text": "White plays the rook to the fourth rank and hides the king behind it."
}
```

- `moves` are played from `start_fen`, and are empty for a position without a line.
- `verdict` is what the board shows in a few words, checked by Stockfish ("White is better", "Draw", "Checkmate", "White mates in 2").
  It is `null` for a game, for an opening's own moves, and for a board with an `answer`.
- `answer` is the best move from `start_fen` as a `Move`, when the board is one to solve, and otherwise `null`.
  Ask before showing it or the `text`.
- `name` and `question` are set in the first lessons (below) and `null` elsewhere: what the board is about ("How it takes"), and the words that ask for the move.

## Running the backend

From `engine/`:

```
uv run chess-coach serve
```

It listens on `127.0.0.1:8000` and reads `CHESS_COACH_TOKEN` and `CHESS_COACH_MODEL` from the environment.
