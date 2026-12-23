# The web workspace

This is the design of what a browser shows, at every width.
The code is in `src/features/desktop/`, plain DOM with its own stylesheets under `.cc`.
Where the code and this page disagree, one of them has a mistake.

## Five decisions

1. The left pane holds Stockfish and one open tool, the middle holds the one board, and the right pane is always the coach, with the only text box.
2. A new visit starts with all the pieces at home, and browsing never changes the position on the board.
3. One press on **Why is this bad?** plays the mistake out on the board, then gives the same position back for another try.
4. Stockfish always looks at full strength, and how hard it is to play against is a separate choice.
5. A phone has the same board, bar and text box, with the tool and the coach sharing the space between them.

## Tabs

A tab is a base line and at most one layer over it.
The base is a game against Stockfish, a finished game, a puzzle set or an opening lesson.
The layer is a trial (moves tried out) or a show (a line that plays by itself).
Leaving a layer puts the base back exactly as it was, so nothing tried or shown can change a game, a score or a puzzle.

- `store/model.ts` has the shapes, and every change is a pure function in `store/`, with tests.
- A library (Games, Puzzles, Openings, Progress, Appearance) opens in the left pane and leaves the board alone.
  Something chosen there opens a tab, or goes to the one that already has it.
- Each tab keeps its own conversation, draft, move, side and tool.
- Closing a tab can be undone from the message that says so, and closing the last one leaves a new board.
- Tabs are named after what they hold, and a double click or F2 renames one.
- Tabs, conversations and drafts are kept in the browser, for each Chess.com account by itself.
  The menu at the top right names the account that is loaded, and choosing another loads the page again with its games and boards.
  What is read back is checked first (`store/persist.ts`), and anything that does not fit is left out.
  Two windows add to what is kept and do not overwrite each other.

## Whose move it is

The line under the board always says who has the pieces and whose turn it is.

| Who | Sign | What can happen |
|---|---|---|
| You | A person | Only the player moves |
| Shared | Two people, yellow outline #E8BD35 | The coach may move the player's pieces too |
| Coach | An eye, blue outline #4788F4 | A line is being shown; the player can pause, step or take over |

- **Allow coach moves** is off on every new tab.
- Stockfish always has the other side.
- The turn is also announced to screen readers, once for each change.

## Stockfish

Stockfish runs in the browser, in a worker of its own (`engine/`), from `public/engine/<version>/`.
It is the same build that analyses the games on the server.

- A new position stops the search for the old one, and a result is only shown for the position it belongs to.
- It searches to depth 18, and rests while the page is hidden.
- A game that was analysed on the server shows those numbers, so the review and the strip agree.
- Scores are in pawns from White's side.
  The bar and the graph both use `clamp(2, 100 / (1 + exp(-pawns / 3.7)), 98)`, with a mate at the very end.
- In a puzzle that is not solved, and while a move of a game is played again, the score, the best line and the arrows are kept back until **Reveal line** or **Solution**.
  The bar stays.
- As the opponent it plays at step 1, 3, 5 or 8 of `engine/levels.ts`, or at the step nearest the player (`GET /api/strength`).
  A step is not a rating, and none is shown.

## A line that plays by itself

- A move takes 160 ms, and its caption stays for 2 seconds, or 3 where arrows show a double attack.
- There is one caption at a time.
- Any arrow key or any row of the line pauses it.
- With reduced motion it starts paused, and changes at once.
- It pauses when a library is opened or another tab is chosen.
- At the end the position from before the move comes back, with **Back to you.**

## The coach

- The answer arrives whole, not word by word.
  Until then two or three words say what is being done.
- A question belongs to the position it was asked about, named under the text box, whatever the player does next.
- A lesson the player asked for opens in a new tab.
  If they went somewhere else in the meantime, a message offers to open it.
- A message that could not be sent stays, with **Retry**.
- The line at the top of an empty conversation is worked out from the board (`coach/prompt.ts`), and no model is asked for it.

## Measures

- The header is 52 px, the tabs 44 px and the line under the board 56 px.
- The left pane is `clamp(276px, 22vw, 364px)` wide and the coach `clamp(310px, 26vw, 462px)`.
  From 901 to 1200 px they are 260 and 276 px.
- The board's side is `8 * floor(min(H - 176, W - left - right - 64) / 8)`.
  At 1440 by 900 it is 680 px at (367, 134), and at 1280 by 720 it is 544 px at (358, 112).
- Up to 900 px wide, the header is 48 px, the tabs 40 px and the line above the board 46 px.
  The side is `8 * floor(min(W - 38, max(264, H - 484)) / 8)`, which is 352 px at (31, 134) on a screen of 390 by 844.
- `geometry.ts` works these out, with tests, and the stylesheets do the rest.
- An arrow for a knight's move goes two squares along and then one across.

## Colours

`desktop.css` has the colours of both themes and `palette.ts` the board's.
Solid blue is for the one next step on a screen.
Everything else is text or a thin outline.

## Keys

| Key | What it does |
|---|---|
| Left, Right, Home, End | Steps through the moves |
| Space | Plays or pauses a line that is being shown |
| Escape | Goes back: out of a library, a line or a trial |
| `/` | To the text box |
| F | Turns the board round |
| Ctrl K | Search |

The squares, the graph, the tabs and every list can be used with the keyboard as well.

## States

Every pane has a picture for loading, nothing there, failed with **Retry**, and offline.
A part that breaks shows its own **Retry** and leaves the others alone, and the whole page has the same with **Start fresh**.

## How to check it

Build it, serve it, and drive it with `puppeteer-core` and an installed Chrome, with real mouse and touch events.
Look at 1440 by 900, 1280 by 720, 1920 by 1080, 960 wide, 390 by 844 and 320 by 568, in light and dark.
