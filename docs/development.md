# Working on ChessBrain

For somebody who changes the code for the first time.
[How it works](how-it-works.md) is the map, and [AGENTS.md](../AGENTS.md) has the rules, for people and for agents.

## Get it running

1. Install [Git](https://git-scm.com), [uv](https://docs.astral.sh/uv/getting-started/installation/) and [Node.js 24](https://nodejs.org).
   uv brings the right Python by itself.
2. Clone this repository, whose address is behind the button "Code" on its page.
   Then fetch the packages, in its folder:

   ```bash
   cd engine
   uv sync
   npm ci
   cd ../app
   npm ci
   cd ..
   ```

   If PowerShell says that running scripts is disabled, write `npm.cmd ci`.
3. Start it with nothing in it, over data of its own that you can break:

   ```bash
   uv run --no-sync --project engine python .claude/skills/verify/serve.py --empty
   ```

   It builds the web app first, which takes a few minutes, and then serves it at <http://127.0.0.1:8031>.
   Give it a name on Chess.com or Lichess, or say how well you play.

You need no key, no account and none of the owner's data for this.
Two things are missing until you add them:

- **The coach's own answers** need Claude Code, signed in with `claude auth login`.
  Reviews, puzzles, lessons and the buttons work without it.
- **The puzzle library** of Lichess is a download of 300 MB that takes about 1 GB on the disk: `uv run chess-coach library` in `engine/`.
  Allow 15 to 20 minutes, once.
  It goes to `engine/data/`, which is what `scripts/start.sh` serves, and `serve.py` without `--empty` serves a copy of that.

## Change something

- **The web app:** leave `serve.py` running, and run `CHESS_COACH_API_TARGET=http://127.0.0.1:8031 npm run web` in `app/`.
  In PowerShell that is `$env:CHESS_COACH_API_TARGET = 'http://127.0.0.1:8031'; npm.cmd run web`.
  That page has the server behind it and reloads as you save.
  [app/README.md](../app/README.md) has the other commands.
- **The engine:** start `serve.py` again.
  `uv run chess-coach --help` in `engine/` lists what can be run by itself.
- **Something that both sides need:** change [api.md](api.md) in the same commit.
  It is the contract, and where the code disagrees with it the code is wrong.

Look at it as a player would before you call it done.
[The `verify` skill](../.claude/skills/verify/SKILL.md) opens every page at six sizes, in light and dark, in the Google Chrome that is installed.

## Check it

| Where | What |
|---|---|
| `engine/` | `uv run ruff check`, `uv run ruff format --check`, `uv run pytest` |
| `app/` | `npm run check`: types, lint and tests |

The engine's tests take some minutes, in four processes at once.
`uv run pytest tests/test_puzzles.py` runs one file, in one process, and `-n 2` or `PYTEST_XDIST_AUTO_NUM_WORKERS=2` gives all of them two.
Jest shares the app's tests out to four as well, and `npm test -- --maxWorkers=2` to two.

On Windows a program without a window gets the slow cores [until it asks for the fast ones](../engine/README.md#speed-on-windows).
The tests, the type check and ESLint ask, for themselves and for what they start, and so does the build of the web app.
For another program, `uv run python -m chess_coach.fullspeed <its process number>` in `engine/` does it.

## Bring it into `main`

1. Make a branch, and commit in plain words what a player notices.
2. Open a pull request.
   There are no checks on GitHub: the owner runs the [no-mistakes](https://github.com/kunchenguid/no-mistakes) gate on it, which does the checks above and a review by [REVIEW.md](REVIEW.md).
3. The owner merges it.
   That does not change the live site: [a release](operations.md) is a step of its own.
