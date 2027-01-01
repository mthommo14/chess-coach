# How ChessBrain works

From a game you have just finished to the coach's answer on the screen.
Files without a folder are in `engine/src/chess_coach/`.

**In one sentence:** Stockfish knows the chess, fixed rules name what happened, and the model only picks and explains.

## From a game to a review

1. **You ask for new games.**
   You press "Look for new games" on the Games page (`app/src/features/desktop/library/Games.tsx`).
   The server starts a separate program for it, so that the page stays quick (`jobs.py`).
   On the hosted copy the wish joins a queue instead, and the owner's computer does the work and uploads the result (`work_queue.py`, `worker.py`, `published.py`).
2. **The games are downloaded** from Chess.com or Lichess, month by month (`collect.py`).
3. **Stockfish looks at every position.**
   It is the build that Chess.com runs in the browser.
   For each move it finds the best one, and how much the move that was played cost, as a fall in the chance to win (`analyse.py`; `one_game.py` when somebody waits for one game).
4. **The mistakes get names.**
   A mistake is a move that cost 10 points of that chance or more, or 5 right after a mistake of the other side, because that chance was missed (`events.py`).
   Fixed rules sort the mistakes into twelve kinds, such as a piece left hanging, and give the game one of nineteen stories, such as "Winning, then lost it" (`classify.py`).
   Mistakes that are alike are grouped (`cluster.py`), and puzzles are made from them and checked by Stockfish (`puzzles.py`).
   All of it goes into one database file (`db.py`).
   No model has been asked anything so far.
5. **You open the game.**
   The server puts the review together (`review.py`), with a plain sentence for each move, also by fixed rules (`commentary.py`).
6. **Some minutes later the labels of the moves get finer.**
   At first a move is called a mistake or a blunder only by the win chance that it lost.
   A second job then has Stockfish look at the game twice more, and the rules of `move_labels.py` go by all of it (`labelled_games.py`).
   They know a great move and a miss as well, and the open review shows them by itself.
   Nobody waits for that job, so it makes room for every other one.

## From a question to an answer

1. **The page sends your words** with the board as you see it (`app/src/features/desktop/coach/turns.ts`).
   The server takes them in (`coach/router.py`), and one file runs the whole answer (`coach/chat.py`).
2. **Code goes first.**
   A plain wish, such as "next" or "give me a clue", is answered without a model (`coach/direct.py`).
   For any other question, code works out which look-up it plainly needs (`coach/first.py`) and runs it (`coach/tools.py`).
   So the right line can be on your board before the coach has said a word.
   Code also writes down what stands on the board (`coach/board.py`), because a model sees that badly.
3. **The model words the answer.**
   On your own computer it is Claude, on your own login.
   On the hosted copy it is a cheaper model through OpenRouter (`coach/openrouter.py`).
   It works out no chess: it asks the tools, connects what they return and says it well.
4. **The answer is checked.**
   On the hosted copy, code reads it before you do (`coach/proof.py`).
   A move or a percentage that no tool gave goes back once to be put right, and what is still wrong is cut.
   Claude's answer comes as it is written, and the moves in it are checked on the way (`coach/lines.py`).
5. **It arrives in small pieces**: words, boards and buttons (`coach/sse.py`).
   The server keeps the talk (`state.py`) and how the answer came to be (`coach/trace.py`), which `chess-coach traces` shows.

[The harness](../engine/src/chess_coach/harness/MAP.md) goes through the second half step by step, with the exact words that the model is sent.

## Words that this repository uses in its own way

| Word | What it means here |
|---|---|
| player | Whose games these are. One account on the hosted copy has one player |
| main, `state` | `coach.duckdb` has what is worked out from the games and is made anew each time. `state.sqlite`, or Postgres on the hosted copy, has what somebody did: puzzles tried, talks, lessons |
| event | One mistake in one game |
| pattern, story | The kind of a mistake, and what happened in a game as a whole |
| library | The puzzles of Lichess. The hosted copy has a part of them |
| path | The steps of learning for a level, with something to do for each (`path.py`) |
| walk | A lesson on the board, one step at a time (`coach/walks.py`) |
| note | A page of the encyclopedia, in `knowledge/` |
| shelf | The search over the notes and over free books (`shelf/`) |
| harness, streams | The way from a question to its answer, and what is put in front of the model for it |
| Jev | A small model that only says how likely a yes is. It picks passages, writes nothing and is off unless turned on |
| thread | One talk with its board, in the list at the left |
| table, sheet | The web app's picture: a board on a table, and the sheets that lie beside it ([DESIGN.md](DESIGN.md)) |
| hosted copy | The site that others sign in to, apart from the one on your computer |
