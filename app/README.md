# ChessBrain app

The app for ChessBrain, in two parts.
In a browser, at any width, it is the workspace described next.
In Expo Go on an iPhone it is the phone app: a chat with the coach and, beside it, a Practice board that he and the coach share.
The coach puts positions, lines and moves to find on the board; he moves pieces, and the coach sees what he did with his next message.
Puzzle sets play on the same board.
The phone app needs no custom native build, and a browser no longer shows it.

- Expo SDK 58 (React Native 0.88, React 19.3), Expo Router, TypeScript in strict mode.
- Package manager: npm (Node 24, npm 11).
- The API it talks to is `docs/api.md` at the repo root.

## The web workspace

`src/features/desktop/` is plain DOM with its own stylesheets, scoped under `.cc`.
A browser begins in `index.web.tsx`, which loads this and nothing of the phone app, and Expo Go in `index.ts`, which loads the phone app and nothing of this.
The build holds it to that ("What the build and the lint step look at" below).
[docs/desktop-ux.md](docs/desktop-ux.md) is its design.

- It is one table with the board on it: the scoresheet and the coach's sheet lie beside the board where the player wants them, the other boards hang at the top edge, and the bar under the board grows into the menu, the search and the pages of the library.
  A phone has one board, with the coach's sheet under it.
- A thread is a conversation and its boards: a game against Stockfish, one of the player's games, puzzles, a lesson, a game between AIs.
- Stockfish runs in the browser, from `public/engine/`.
- The chat's stream, the puzzle rules, the attempt queue and the API client are the phone app's own code, so the two behave the same.
- `npm run build:web` writes `dist/`, which the backend serves at `http://localhost:8000`.

## The two panes of the phone app

- On a screen 768 points or wider, such as a tablet, Chat is on the left and Practice on the right, with a divider that can be dragged.
  The board pane keeps at least 360 points, the chat keeps at least 360, and the board pane takes at most 70% of the width, as in T3 Code's web app.
  The width is remembered.
- A phone shows one pane at a time, switched with the Chat and Practice control in the header.
  A blue dot on the other pane's label says something happened there: the coach put something on the board, or replied while he was on the board.
  When the coach shows something, the chat gets a small snapshot of it at that point; tapping it puts it back on the board and opens Practice.
  On the board, the coach's reply to his answer to a find-the-move shows under the board, so the back and forth needs no switching.
- The Practice pane holds one board and what it is doing: his own board, a position or a line from the coach, a move the coach asked him to find, or a puzzle set with its prompt, hint, solution, skip, result, progress and summary.
  Back, forward, reset and flip are always under the board.
- Every message carries the board (`BoardState` in `docs/api.md`): what it is used for, the moves since the coach last saw it and who played each, and the position on screen.
  An answer to a find-the-move goes to the coach by itself, as soon as the coach is free.
- The conversation, the board, where he was in a set and the pane on screen are kept on the device, so a reload carries on where it was.
  A puzzle that was half solved starts again from its first position, with the mistakes and hints it already had; a finished one stays finished.

## Setup

```
cd app
npm ci
```

## Run it on the iPhone

1. Start the backend from `engine/` (`uv run chess-coach serve`, on `127.0.0.1:8000`), or use the mock (below).
2. From `app/`, run `npm start` (or `npm run start:mock` to use the mock instead of the backend).
3. Scan the QR code with the iPhone camera; it opens in Expo Go.
   The phone must be on the same Wi-Fi as the computer.
   If it is not, use `npx expo start --tunnel` (or `npm run start:mock -- --tunnel`).
   Expo's tunnel needs you to be logged in once with `npx expo login`.
   Through the tunnel the real backend answers only when it was started with `CHESS_COACH_ALLOWED_HOSTS=.exp.direct`, which `scripts/start.ps1` does.

Never start the dev server with `CI=1`: it turns off reload in Expo Go.

## Commands

All commands run from `app/`.

| Command | What it does |
|---|---|
| `npm start` | Start the Expo dev server, proxying `/api` to the backend on `127.0.0.1:8000`. |
| `npm run start:mock` | Start the mock backend and the Expo dev server proxying to it. Extra arguments go to `expo start`, for example `npm run start:mock -- --tunnel`. The mock has no games and no progress of its own, so the web workspace needs the real backend, or the mock in front of one (below). |
| `npm run build:web` | Build the web app into `dist/`, which `chess-coach serve` serves, or into a folder of your own: `npm run build:web -- <folder>`. It is Expo's export and what `dev/build-web.js` does to the page and looks at after it, so do not call the export by itself. |
| `npm run web` | Start the dev server and open the web target. |
| `npm run mock` | Start only the mock backend on `127.0.0.1:8010` (`--port` or `MOCK_API_PORT` to change it). |
| `npm run typecheck` | Type check with TypeScript. |
| `npm run lint` | Look at the style sheets (`dev/check-styles.js`) and lint with ESLint (`expo lint`). |
| `npm test` | Run the unit tests with Jest: those of the workspace and of `dev/` as a browser loads them, and the others with the `jest-expo` preset (`jest.config.js`). `npm test -- <part of a path>` runs some files. |
| `npm run check` | Type check, lint and tests in one go. |
| `node dev/packages.js` | Run `npm ci`, but only when the packages are not there yet, or when `package.json` or the lock file has changed since. |
| `npm run doctor` | Run `expo-doctor`. |
| `npm run fixtures` | Rebuild `dev/fixtures/puzzles.json` from the specs in `dev/build-fixtures.mjs` (chess.js computes every FEN and SAN). |
| `npm run pieces` | Rebuild `src/features/board/pieceSvgs.ts` and `src/features/desktop/board/pieceArt.ts` from the piece SVGs in `assets/pieces/`. |
| `npm run pieces:fetch` | Fetch the piece sets in `public/pieces/` that come from Lichess, at a fixed commit. |
| `npm run icons` | Draw the app's icons and the favicon from the mark in `Brand.tsx`. It needs `CHROME=/path/to/chrome`. |
| `npm run about` | Rebuild `public/about.html` from `THIRD_PARTY_NOTICES.md`, and `public/privacy.html` ("What I keep about you") from `PRIVACY.md`. |
| `npx expo export --platform ios` | Prove the iOS bundle builds (output in `dist/`). |

### What the build and the lint step look at

- `npm run build:web` looks at what it has built, and leaves no page when something is wrong, so a bad build is never served:
  - The script has only the packages of the workspace in it, which are `PACKAGES` in `dev/check-script.js`, and what React and Expo bring with them.
    A source map that Expo writes for this says what is in the script, and is not in the folder afterwards.
  - Every style sheet is in the page once, in the order of `styles/index.ts`.
  - Every colour, size or time that a style or the script asks for has a value.
  - Only `tokens.css` gives its names a value.
- It also gives the variables of the script their short names once more, for the whole script at once and not file by file as Expo does.
  The script does the same as before, and packed for its way to the browser it is about 5% smaller.
- `npm run lint` takes each style sheet through the same part of Expo, in about a second, and looks at the last two in the styles alone.
  Which names only a script gives a value it has in a list, `BY_SCRIPTS` in `dev/check-styles.js`.
  It also finds a sheet that `styles/index.ts` does not load or loads twice.
- ESLint lets no file but `styles/index.ts` import a style sheet, and no file of the workspace import another package.
  A package that comes by way of a file outside of the workspace is only found by the build.

## How the app reaches the backend

The app uses one origin for the bundle and the API.
Every call goes to `/api/...` on the Expo dev server, and `metro.config.js` mounts a proxy (`dev/api-proxy.js`) that forwards it to the backend.
Responses are piped through unbuffered, so the chat's server-sent events stream intact.

- The proxy target is `CHESS_COACH_API_TARGET`, default `http://127.0.0.1:8000` (the real backend).
  `npm run start:mock` points it at the mock on port 8010.
- On the phone, the app reads the dev server's address from the URL its bundle was loaded from, so it works on the LAN and through `expo start --tunnel` with no IP address in the code.
  On the web it uses relative URLs.
- The proxy puts the name it was asked for in `X-Forwarded-Host`, and the backend refuses one that is not `localhost`, an IP address or a name in its `CHESS_COACH_ALLOWED_HOSTS` (`docs/api.md`, "Who may ask").
- If the backend is down, the proxy answers `502` with the contract's `unavailable` error, and the app shows that the coach is unreachable.
- When it starts, the phone app asks `GET /api/health` who is here and in which time zone to show days and times (`src/features/signin/zone.ts`).
  It is about the usual player, or the first one when that one is not there: it has no page for choosing another.
  It opens when that is answered, or after 2 seconds on the clock it has, and asks again every 5 seconds until the server has answered.
  When the zone comes after the app has opened, what is open stays as it is and only the times are drawn again (`src/lib/useTimes.ts`).

## Environment variables

| Variable | Where | What it does |
|---|---|---|
| `CHESS_COACH_API_TARGET` | Dev server | Backend the `/api` proxy forwards to. Default `http://127.0.0.1:8000`. |
| `EXPO_PUBLIC_CHESS_COACH_TOKEN` | App | When set, every API call sends `Authorization: Bearer <token>`. Must match the backend's `CHESS_COACH_TOKEN`. |
| `CHESS_COACH_TOKEN` | Mock | When set, the mock requires that bearer token, like the real backend. |
| `MOCK_API_PORT` | Mock | Port for the mock backend. Default 8010. |

## The mock backend

`dev/mock-api.mjs` implements the endpoints the phone app uses with in-memory state and the fixture puzzles in `dev/fixtures/puzzles.json` (real, legal chess, checked by `dev/fixtures.test.ts`).
What the chat does depends on the message:

- an answer to a find-the-move (`board.answer`) gets a reply saying whether it was right;
- a message with "solve" or "find" sets a move to find from a fixture position (a `find_move` board event);
- a message with "show" or "line" plays a fixture's solution as a line (a `line` board event);
- "what about" or "instead" talks about his last move on the board;
- "why" or "wrong" with a puzzle on the board explains that puzzle;
- a message about puzzles streams a reply with tool calls and creates a puzzle set (one with "Caro" in it builds a Caro-Kann set);
- a message with the word "fail" streams a little and then sends an `error` event;
- anything else gets a short Markdown reply.

Like the real backend, it refuses a board with an illegal position or move (checked with chess.js) and an empty message that is not an answer.

Text streams in small chunks, with `: ping` comments every 2 seconds; Stop (interrupt) and the `409` for a second message during a turn both work.

### Signing in, linking and the first minutes

With `--hosted` the mock is the hosted copy as well: codes, sessions, the account, the account on Chess.com or Lichess, and the job that fetches and looks at its games, with every error and wait that `docs/api.md` names (`dev/mock-accounts.mjs`).
With `--empty` it is a computer on which nobody has been set up yet.
No email is sent and no site is asked, and the code is always 12345678.

```
npm run build:web -- <folder>
node dev/mock-api.mjs --port 8056 --hosted --pace 0.4 --web <folder> --behind http://127.0.0.1:8057
```

- `--web` serves a build at the same address, and `--behind` sends whatever the mock does not know on to a real engine with an empty data folder.
- `--pace 0.4` lets everything take 0.4 of its time.
- What the address or the username begins with or has in it decides what goes wrong: the head of `dev/mock-accounts.mjs` has the list, such as `nomail@example.com` for an email that cannot be sent and `away_player` for a site that does not answer.
- `POST /mock` changes the account, the player or the job on the spot, for a state that would take long to reach.
  `{ "account": { "full": true, "rests": true } }` is an account that keeps nothing more, on a day on which Stockfish has searched long enough.

## Where things are

| Path | What it holds |
|---|---|
| `index.web.tsx`, `index.ts` | Where the browser begins, and where the phone app does. |
| `src/app/` | The phone app's routes: Chat and Practice (`index.tsx`) and the set list (`sets.tsx`). |
| `src/api/` | Types for `docs/api.md`, the client, the server-sent events reader and the dev-server origin. |
| `src/features/chat/` | The chat: state reducer, provider (persistence, streaming, stop, retry, board events), the chat pane, feed, Markdown, tool rows, composer. |
| `src/features/practice/` | The Practice board: its model (`practiceModel.ts`: what the board is used for, its moves, what the coach has seen, the board sent to the coach), provider (persistence, sets, answers and attempts), the pane, and the snapshot shown in the chat. |
| `src/features/desktop/` | The web workspace. ["Where things are"](docs/desktop-ux.md#where-things-are) in its design says what each folder holds. |
| `src/features/workspace/` | How the phone app's panes share the screen: the rules (`paneRules.ts`), the provider (pane on screen, dots, divider width) and the divider. |
| `src/features/board/` | The chess board: geometry, piece tracking for animation, tap and drag, promotion picker, the coach's arrows and highlighted squares, pieces. |
| `src/features/puzzle/` | The puzzle state machine (with the moves on the board and his wrong tries), the puzzle's parts in the pane, set progress and the attempt queue. |
| `src/theme/`, `src/ui/` | Colour tokens, type scale and the small UI kit ported from T3 Code's mobile app. |
| `dev/` | The mock backend, the `/api` proxy, the fixture, piece, icon, typeface (`build-font.py`) and About and privacy page generators, the build with the first screen it draws into the page and what looks at it (`build-web.js`, `first-screen.js`, `check-script.js`, `check-styles.js`), and what the tests of the web workspace stand on: a browser with several windows (`fake-browser.ts`), a real document to draw a part of the page in (`fake-page.ts`), a pointer that pulls (`fake-hand.ts`) and a server that keeps the threads (`fake-threads.ts`). |
| `docs/t3-port-notes.md` | Which T3 Code files informed which of ours, and what was swapped to stay inside Expo Go. |
| `docs/desktop-ux.md` | The design of the web workspace. |
| `public/` | What the site serves as it is: Stockfish, piece sets, the typeface, the icons, the About page and "What I keep about you". |
| `THIRD_PARTY_NOTICES.md` | Licences for the T3 Code design, the chess pieces, Stockfish, the packages in the web app's script, the typefaces and the icons. |
