# Agent instructions for Chess Coach

Read [README.md](README.md) first for what Chess Coach is, the layout and how to run it, and [docs/how-it-works.md](docs/how-it-works.md) for the way from a game to an answer.
Then read the README of the part you are changing: [engine/README.md](engine/README.md) or [app/README.md](app/README.md).

## House rules

- Never use an em dash anywhere; use a plain dash.
- In Markdown files, put each sentence on its own line.
- Write everything a person reads in plain, specific words, with nothing that reads as AI-generated.
  That covers docs, reports, commit messages and the text in the app.
- The player is a setting (`config.username()` and `config.player_name()`).
  Never write a real player's name or username into the code, the docs or the tests; use `example_player` and Alex.
- Prefer quality, simplicity, robustness and long-term maintainability over development speed.
- Be picky about the UI and hold a pixel-perfection standard.
  If something looks off, fix it, even when it is not what you were working on.
  [docs/DESIGN.md](docs/DESIGN.md) says what good looks like here.
- Before you say that a change to `app/` or `engine/` is done, check it in the running app with the `verify` skill ([.claude/skills/verify/SKILL.md](.claude/skills/verify/SKILL.md)).
- Fix lint and test failures and flakiness on sight.
- A bug fix starts with reproducing the bug the way the player would meet it.
- Statistical honesty beats optimism: report noise, sample sizes and anything that did not work.
- Never guess library or SDK usage.
  Read the official documentation or the installed package source first.
- Never push to `main`, and never add a co-author or an agent's name to a commit message.
  The owner reviews before anything is pushed.
  There is one exception, which the owner has allowed: while the loops run, a round of [loops/SHIP.md](loops/SHIP.md) may bring the branch `loops` into `main` through the gate.
  It never changes the live site.
- A change goes into `main` as a pull request that the `no-mistakes` gate has checked ([.no-mistakes.yaml](.no-mistakes.yaml)).
  [docs/REVIEW.md](docs/REVIEW.md) says what a review reports, and that it holds the change against T3 Code's source.
- Temporary files go in a `.scratch_<name>/` folder at the top of the repository, which git ignores.
- Leave no server running when you finish: run `scripts/stop.sh`, or `scripts\stop.ps1` on Windows.

## The contract

[docs/api.md](docs/api.md) is the contract between `engine/` and `app/`.
Where the code and the contract disagree, the code is wrong.
A change to the API changes `docs/api.md` in the same commit, and the report says so, because the other side depends on it.
Where the contract is silent and you have to choose, choose, make both sides match, and write the choice into `docs/api.md`.
[docs/shared.json](docs/shared.json) lists what both sides must name alike: the pages, the labels of a move, the coach's tools and the steps of Stockfish.
A test on each side holds its own values against it, so a change to one of them changes the list and the other side in the same commit.

## Chess conventions

These come from the original analysis the project grew out of and must stay the same.

- The engine is Stockfish 19 lite, single-threaded (npm `stockfish@19.0.1`, the `stockfish-19-lite-single.js` build that Chess.com runs in the browser), run through Node, depth 18 for game analysis.
- Engine analysis is slow, about a second per position per worker, so analyse only the games you need.
- Win chance uses Lichess's logistic: `50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)`, with mates stored as +/-10000 centipawns.
- Per-move accuracy uses Lichess's formula: `103.1668 * exp(-0.04354 * (win_before - win_after)) - 3.1669`, clamped to 0-100, from the mover's side.
  This is the accuracy of one move, as `moves` keeps it.
- A game's accuracy (`game_accuracy.py`) is worked out from Stockfish's scores of the whole game, and is not an average of its moves' accuracy.
  It comes close to Chess.com's accuracy and will not match it.
  It can be further off in games with many mistakes, and it is little tested in bullet games and for players rated over 1200.
  [engine/README.md](engine/README.md#conventions) has the rule and how it was tested.
- A move has two labels, both by fixed rules.
  The bands (`moves.cls`) are Chess.com's expected-points-lost bands: Best (the engine's move), Excellent (under 0.02), Good (under 0.05), Inaccuracy (under 0.10), Mistake (under 0.20), Blunder (0.20 or more).
  Puzzles, patterns, mistakes per game, Progress and the benchmark go by them or by the win chance that a move lost.
  The labels of `move_labels.py` know Great and Miss as well, and aim to feel like the ones players know from Chess.com.
  A review shows them, and the coach says the label that the board shows.
  A game that has none yet, a move that the player tries and a game between AIs show the bands.
- The labels of `move_labels.py` need the full-size Stockfish 19 (`stockfish-19-single` in the same npm package) beside the lite one, and every depth from 1 to 18 of both.
  Only the computer that analyses games has it.
  Their numbers (`rules_two.json`) were chosen once and are fixed, and a language model only explains a label.
- When coaching began, the coaching focus and the time zone are settings of each player (`config.coaching()`), never constants.
  The benchmark is the games of the 30 days before coaching began, of the kind the player's numbers are about (`config.time_class()`, rapid unless set); a player without that setting has none.
- A single game is noise; about 20 games are needed before calling a change.
- Timestamps are stored in UTC and shown in the player's time zone, Perth's (AWST, UTC+8) unless set.
- Stockfish is the source of truth for every chess fact.
  The coach chooses, groups and explains, and never invents a position, a move or an evaluation.

## Engine conventions

- All data lives under `CHESS_COACH_DATA_DIR`, `engine/data/` by default; no code may assume another place.
- `coach.duckdb` is rebuilt whole by the pipeline and swapped in atomically; `state.sqlite` holds puzzle sets, attempts and chat sessions and is never touched by a rebuild.
- `state.py` is the only way to the state, because the hosted copy keeps it in Postgres.
  SQL there must work in both, and `tests/test_shared_state.py` compares them.
- A change to the state's tables is a new step at the end of `migrations.py`.
  Never edit a step that has gone out, and only add: the version before it still runs while a new one goes live.
- There is one hosted copy, and anyone can open an account on it with an email address and a code (`CHESS_COACH_SIGN_UP`).
  An account sees only its own player, and gets the same `404` for somebody else's as for one who does not exist.
  A new route or tool is about the player that `players.Choose` has let through, and never takes a player's id from anywhere else.
  The owner's players (`main` and those from the settings) belong to the account that has proved `ALLOWED_EMAIL`, and to no other.
  Everything that is not the hosted copy is for the owner's machine and a trusted home network, as the README's security section says.
- What the API imports at start must be in `hosting/pyproject.toml`; the pipeline's packages and the Claude SDK are not, and are loaded where they are used.
- The coach has only its own in-process tools and loads none of this machine's Claude settings, `CLAUDE.md` files, skills or MCP servers.
  Keep it that way.
- `chess-coach mcp` is the other way in, for any Claude the owner connects.
  It shares the tools in `coach/tools.py` and never copies them.
  It calls no model unless the owner has turned Jev on (`CHESS_COACH_JEV=1`): then `search_knowledge` asks it, and with `CHESS_COACH_MEANING=1` the model for the meaning as well, within the day's limit.
- What can be computed is computed: labels, patterns, stories and rankings come from fixed rules, and the model only explains them.

## App conventions

- The app must run in Expo Go from the App Store, on Expo SDK 58: no development build, no prebuild, no native module that Expo Go lacks.
- Expo changes its APIs every SDK release.
  Read the docs for the installed version (`https://docs.expo.dev/versions/v58.0.0/`) before using an Expo or React Native API.
- Add an app package with `npx expo install <package>`, which picks the version that fits the SDK.
- A browser shows the workspace in `src/features/desktop/` at every width: plain DOM, its own stylesheets, no React Native views.
  Drive the built site with the `verify` skill, which opens it in the installed Chrome through Playwright, at 1440 by 900, 1280 by 720, 1920 by 1080, 960 wide, 390 by 844 and 320 by 568, in light and dark; `app/docs/desktop-ux.md` is the design.
- The phone app (`index.tsx`, `sets.tsx` and the `chat`, `practice`, `puzzle` and `workspace` features) runs in Expo Go only.
- React Compiler is on.
  A hook that reads an outside store must return what `useSyncExternalStore` gives it, or the compiler memoises a stale value.
- The look and behaviour of the chat follow T3 Code's mobile app; `app/docs/t3-port-notes.md` maps what was taken from where.

## Out of scope for now

- EAS builds, TestFlight, app store assets, and anything else that needs a native build or an Apple developer account.
- Payment, plans with different limits, and an admin page.
- New features or redesigns, and changes to the puzzle thresholds or the clustering, unless a brief asks for them.
- A native Stockfish binary, an on-device engine, and ratings for his own puzzles.
- Changing Windows Firewall or any other machine setting, and installing global tools.
  If something is missing, report it.
