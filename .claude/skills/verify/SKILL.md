---
name: verify
description: Prove that a change to ChessBrain works by using the app the way a player does - serve this checkout over a copy of the data, open its pages at every size in light and dark, drive the flow that changed, and look at the pictures. Use it before you say that a change to app/ or engine/ is done, and to reproduce a bug before fixing it.
---

# Verify a change to ChessBrain

Tests say that the code does what its author thought.
This says whether the player sees the right thing.
Do both, and do this one last, on the code you are about to commit.

## 1. Run the checks of the part you changed

In `engine/`: `uv run ruff check`, `uv run ruff format --check` and `uv run pytest`.
In `app/`: `npm run check`.

## 2. Serve this checkout

From the top of the repository, in the background:

```bash
uv run --no-sync --project engine python .claude/skills/verify/serve.py
```

It serves on <http://127.0.0.1:8031> over a copy of the player's data in `.scratch_verify/data`, so nothing you press can harm the real one.
A player of `.local/players.json` whose data is in a folder of its own is copied there as well, to `players/<id>`.
It builds the web app first when its source is newer than the last build, which takes a few minutes.
A change of nothing but its tests (`*.test.ts` and `*.test.tsx`) does not build it again.
Wait until it prints `Serving at`, then until the address answers.

- `--empty` starts with no data and with nobody set up, which is what a new player meets, also on a computer whose `.local/player.json` names somebody.
  Look at that too when you change a first visit or an empty state.
  Until somebody is added there, a request about a player is answered with 404, and after that one that needs games with 503, as the contract says.
  Where `look.py` reports those, give it the option `--allow 404,503`.
- `--port` takes another port when 8031 is taken.
  Port 8000 and `engine/data` are the player's own: never use them.

## 3. Open the pages

```bash
uv run .claude/skills/verify/look.py http://127.0.0.1:8031 puzzles progress
```

Name the pages your change can reach, without a slash in front.
They are `play`, `games`, `puzzles`, `lessons`, `ai`, `encyclopedia`, `progress` and `you`; with no name it opens the start page.
A name that is not a page shows the start page and passes, so check the spelling.

It opens each page at six sizes in light and dark, and fails one that throws an error, has a failed request, is empty or scrolls sideways.
While you work, `--sizes 1440x900,390x844` is quicker.
Run all six before you are done.

## 4. Drive the flow that changed

A page that opens is not a feature that works.
Write a short script in `.scratch_verify/` that does what the player does, with real clicks and keys, and that checks what they would see.
Reach things by their words or their role, as a person does.

```python
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    page = p.chromium.launch(channel="chrome").new_page(viewport={"width": 1440, "height": 900})
    page.goto("http://127.0.0.1:8031/puzzles")
    page.get_by_role("button", name="Solve it").click()
    expect(page).not_to_have_url("http://127.0.0.1:8031/puzzles")
    page.screenshot(path=".scratch_verify/shots/solve.png")
```

Run it with `uv run --with playwright==1.57.0 python .scratch_verify/<name>.py`.

For a bug, write the script first and see it fail for the reason the player reported.
Then fix the bug and see the same script pass.

Try what a player does by accident as well: Back, a reload, a second press, a wrong move, Escape.

Asking the coach a question uses the owner's Claude plan or their OpenRouter credit.
Ask one or two, and only when the change touches the coach.

## 5. Look at the pictures

Open the pictures in `.scratch_verify/shots` and read them against [docs/DESIGN.md](../../../docs/DESIGN.md).
A script cannot see that a gap is uneven, a word is cut off or a colour is dull.
Look at one wide and one phone picture of every page you changed, in light and in dark, at the least.
Fix what looks off, also when it was there before you.

The pictures show real names from the player's games.
They stay in `.scratch_verify/`, which git ignores: never commit one or put a name from one in a report.

## 6. Finish

Stop the server you started.
Say what you drove, at which sizes, and what you saw.
Say what you did not check, and why.
