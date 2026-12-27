+++
goal = "Less has to come and less has to be done before the player can go on: bytes, requests, calls, statements, modules."
may = ["app/**", "engine/src/**", "engine/tests/**", "docs/api.md", "docs/architecture.md", "!app/package.json", "!app/package-lock.json", "!engine/src/chess_coach/harness/**", "!engine/src/chess_coach/knowledge/**"]
weight = 1.0
measure = "quick"
most_lines = 400
+++

# quick

## What better means

A player opens the page and can move a piece, or asks for a page of the library and sees it, with less on the way.
Everything they see and can do stays as it is.

## How it is measured

`loops/measures/quick.py` measures the checkout before and the one after, side by side, over the made-up player's data.
Only counts decide, and the same code gives the same counts each time:

- **A first and a second visit** in Chrome: requests, and Brotli bytes of the page with its script and style, and of the rest.
- **Ways to the server until the board can be used**, with its pieces on it: how many requests had to wait for each other, on both visits together. Each one is a trip round the world for somebody far away.
- **All eight pages**: calls to the API, and the bytes of their answers.
- **Every address of the API that can be read**, each asked twice: statements, rows read, and the steps SQLite took. The connections of DuckDB and SQLite are wrapped from outside.
- **The coach's first word**: statements before it, with a model that answers at once.
- **Modules** loaded at the start, at the start of what `hosting/app.py` runs, and once the first page is answered. The last one is there because loading later what is needed anyway gains nothing.

What must not get worse: words and buttons on the pages, errors, addresses that go away, any one address that asks three statements more, and the page and all script together.
Times are taken in turns, three times each, and only say no when something takes half as long again.

For looking at one checkout by yourself, with tables of what costs most:

```
python -m loops.measures.quick <checkout> <a folder of your own>
```

It writes `seen.md` there.
A judged round has the same file in its work folder, under `quick/`.

## What a round does

1. Run the line above on your checkout, and read `seen.md`.
2. Take the largest thing that nobody needs: a call made twice, a table read again, a script of another page.
3. Look at the code that asks for it, and find out why it does. A reason that still holds ends the round: write it down.
4. Take it away where it comes from. A cache is the last way and not the first: it has to be told when what it keeps is no longer true, and a test has to show that it is.
5. Run the tests of the part, and the line above again.
6. Look at the page itself in a window and on a phone, on a first visit and on a second one.

The made-up player has few games, and a real one can have ten thousand.
So look now and then at what grows with them: put many copies of the made-up games into the data of your work folder and see which address reads more rows for it.
Look also at what the page does on a slow network, and when the connection drops in the middle: the player has to see what is there already, and the rest has to come by itself.

## What to try first

Numbers are from the made-up player's data, on 26 December 2026.

1. **Each connection to the state asks four things before its own question**: `PRAGMA journal_mode`, `sqlite_master`, the migrations it has had, and `PRAGMA foreign_keys` (`state.py`, `connect` and `_migrate`). That is 104 of the 672 statements of all addresses for the migrations alone. A process that has seen a file has seen its migrations.
2. **`/api/brilliant` opens 26 connections and asks 78 statements**, 62 of them for the second time, and is the slowest address with 145 ms at full speed. The first page asks for it. It asks four times whether the table is there, reads the player's level four times and all attempts three times.
3. **All pages are in one script** of 1,413 KB, 421 KB on its way. The encyclopedia, the progress page, the games between AIs and the settings could come with the page that needs them. `dev/build-web.js` expects one script, so it has to learn that.
4. **On a first visit the pieces come last.** With 400 ms for each way the board can be used after 1.5 s, and its twelve pieces come between 2.4 and 3.5 s: twelve files, asked for after nine calls to the API, with which they share the six connections of a browser. The page could name them at its head, or they could be one file.
5. **The page itself is 244 KB, 50 KB on its way**, before anything else can begin. In it are 132 KB of style for the whole app, 44 KB of early script and a picture of the table. The style of the library's pages could come with those pages.
6. **`/api/player` asks 40 statements over 5 connections** for 432 bytes, and it is on the first page. Counts of tables could be one statement.
7. **`/api/path` opens 12 connections and `/api/progress` 12.** One connection for one request would do.
8. **The page of the games between AIs asks for the same game twice**, `/api/ai-games/{name}`, each time it is opened. It is the only address that a page asks for more than once.
9. **The first page asks for `/api/brilliant`, `/api/path`, `/api/walks`, `/api/ai-games` and `/api/training-options` as well**, before anybody opened the pages that show them. All eight pages ask for the same 13 addresses again each time they are opened by their address.
10. **The state is opened 16 times before the coach's first word**, with 107 statements in all.
11. **589 modules at the start**, 689 for the hosted copy and 769 once the first page is answered. `opentelemetry` (30), `pygments`, `watchfiles`, `click` and `python_multipart` are among them, and nothing of ours asks for them by name.

## Out of bounds

- No new package, and none newer: the two lock files and `package.json` stay as they are.
- The API stays what it is. When an answer has to change, `docs/api.md` changes in the same commit, and an app that was loaded before the change still has to work with it.
- Nothing that a player sees comes later, goes away or is said in fewer words for a smaller number.
- No data is thrown away, and there is no new migration.
- `hosting/` and `migrations.py` wait for the owner. What the hosted copy loads at its start comes from `engine/src`, and can be made less there.
- The live site and its database are not measured and not touched.
- Nothing in the code asks whether it is being measured.
