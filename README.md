# ChessBrain

ChessBrain studies your games from Chess.com or Lichess and coaches you.
The repository, the Python package and the command line tool keep their first name, Chess Coach.
It is a working prototype.

- The backend analyses your games with Stockfish, names each kind of mistake and what happened in each game by fixed rules, and turns the mistakes into puzzles checked by the engine.
- It also holds the 6.2 million puzzles of the Lichess library, an opening book and a small set of chess notes.
- In a browser you review games, solve puzzles made from your own mistakes, play a position on against Stockfish, learn openings, replay AI vs AI games, and chat with a Claude coach that can use the board.
- Any Claude can be the coach too, through the MCP server, with no app open.
- The phone app has the chat, the board and the puzzles.

Stockfish decides every chess fact, and Claude picks and explains.
Everything runs on your own computer.
If you want it from anywhere, you can also put a copy online, for you alone or for anyone with an email address.

## What is where

| Path | What it holds |
|---|---|
| `engine/` | The Python backend: data pipeline, puzzles, HTTP API and the coach. See [engine/README.md](engine/README.md). |
| `app/` | The Expo app: the web workspace and the phone app. See [app/README.md](app/README.md) and [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| `scripts/` | `start.sh` and `stop.sh` for a browser on Linux, macOS or Git Bash, `start.ps1` and `stop.ps1` for Windows and the phone. |
| `hosting/` | What the private copy on Vercel needs besides the code. `scripts/deploy.sh` puts it there. |
| `docs/how-it-works.md` | From a finished game to the coach's answer, step by step. Read this first. |
| `docs/development.md` | How to change something: get it running, check it, bring it into `main`. |
| `docs/operations.md`, `docs/worker.md` | Running the hosted copy, and the computer that reads everybody's games for it. |
| `docs/api.md` | The contract between the backend and the app. |
| `docs/shared.json` | The names and numbers that both sides must have alike: pages, the coach's tools, the steps of Stockfish. A test on each side holds its own against it. |
| `loops/` | How agents improve ChessBrain by themselves, one measured change at a time. The app does not need it. See [loops/README.md](loops/README.md). |
| `ai-games/` | Games that two Claude models played against each other. |
| `third_party/` | The Lichess puzzle tagger, vendored unchanged. See [third_party/README.md](third_party/README.md). |
| `logs/` | Made by the start scripts. One log per service, the process ids and the QR code. Not committed. |
| `.local/` | Your player settings, and the access token `start.ps1` makes on its first run. Not committed. |

## First-time setup

This needs [Git](https://git-scm.com), [Node.js 24](https://nodejs.org) and [uv](https://docs.astral.sh/uv/getting-started/installation/), which brings Python 3.13 by itself.
The commands are the same in PowerShell and in a Linux or macOS shell.
If PowerShell says that running scripts is disabled, write `npm.cmd` for `npm`.

Clone this repository, whose address is behind the button "Code" on its page, and then, in its folder:

```powershell
cd engine
uv sync
npm ci
cd ../app
npm ci
```

Then import the puzzle library, a 300 MB download that takes about 1 GB on the disk.
Allow 15 to 20 minutes for it, once:

```
cd ../engine
uv run chess-coach library
```

The coach signs in with the Claude Code login on this computer: install Claude Code and run `claude auth login`.
Without a Claude plan it can run on [OpenRouter](engine/README.md#the-coach-on-openrouter), which has to be turned on and costs money for every message.
Everything but the coach's own answers works without either.

Now [start it](#use-it-in-a-browser) and open the page.
On the first visit it asks how well you play, or for your account on Chess.com or Lichess.
From an account it fetches your newest games and has Stockfish look at them, and there is something to do meanwhile.
Everybody who plays on this computer can be added in the same way, with "Add a player" on the page "You".
Everything lands in `engine/data/`, which is not committed.

### Setting up a player without the page

One player can be named in `.local/player.json` at the top of the repository instead:

```json
{"username": "your_chess_com_username", "name": "what the coach calls you"}
```

`name` is optional.
The file can also say when coaching began, what you agreed to work on and your time zone: see [engine/README.md](engine/README.md#what-coaching-goes-by).
The environment variables `CHESS_COACH_USERNAME` and `CHESS_COACH_PLAYER_NAME` do the same and win over the file.

Then fetch and analyse the last week of games:

```
cd engine
uv run chess-coach refresh --days 7
```

Allow about three minutes a game on a small two-core computer.
It analyses rapid games.
If you play another speed, add `--time-class blitz` (or `bullet`, `daily` or `all`), and to look further back, `--days 30`.
Games of every speed can be reviewed and give puzzles, but the rating and the progress numbers count one kind of game only: rapid, unless your `time_class` says another (see [engine/README.md](engine/README.md#what-coaching-goes-by)).

## Use it in a browser

From the top of the repository:

```bash
./scripts/start.sh
```

Open http://localhost:8000.
The script builds the web app when it has changed, starts the backend, and says when it is ready.
While it runs already it only says so: stop it first to see a change.
`./scripts/stop.sh` stops it.
Both work in Git Bash on Windows too.

In PowerShell on Windows, the same is:

```powershell
.\scripts\start.ps1 -Browser
.\scripts\stop.ps1
```

It opens nothing to the network: only this computer can reach the app, and no Expo dev server runs.
The settings that you made in that PowerShell window, such as `$env:CHESS_COACH_AI_GAMES = '0'` or `$env:CHESS_COACH_PROVIDER = 'openrouter'`, go along to the backend that `start.ps1` starts.
One that runs already keeps those it was started with, so stop it first.

If it runs on another machine, forward the port and open the same address on your own computer:

```bash
ssh -L 8000:localhost:8000 <that machine>
```

It works at any width, on a phone's browser too.

## Use it from Claude, with no app

The MCP server gives any connected Claude the same tools the app's coach has.
It runs over stdio and opens no port.
It calls no model itself, unless you have turned on the look-up with `CHESS_COACH_JEV=1`: then its `search_knowledge` asks a small model on OpenRouter, within the day's limit.

```bash
claude mcp add --scope user chess-coach -- uv --directory /path/to/chess-coach/engine run chess-coach mcp
```

Then start Claude Code anywhere and ask, for example:

- "Review my last game."
- "What do I keep getting wrong?"
- "Give me 10 puzzles on that."
- "Teach me the Vienna Gambit."

[engine/README.md](engine/README.md#the-mcp-server) lists the tools and says how they differ from the app's.

## Start and stop on Windows, for the phone

Open PowerShell in the repository and run:

```powershell
.\scripts\start.ps1
```

It starts the backend and the Expo dev server in the background and waits until both answer, which takes under a minute.
Then it prints the link for Expo Go, such as `exp://<your PC's address>:8081`, and writes its QR code to `logs\expo-go-qr.png`.
Both keep running after you close the PowerShell window.
Running `start.ps1` again while they run changes nothing and prints the link again.

To stop both and free ports 8000 and 8081:

```powershell
.\scripts\stop.ps1
```

`start.ps1` also checks that Windows Firewall lets the phone in, and that the PC's address has not changed since the last start.
If something needs your attention, it says what and which command to run.

To work on the app on Linux or macOS, make an access token once, then run each server in its own terminal, from the top of the repository:

```bash
mkdir -p .local && [ -f .local/chess-coach-token ] || openssl rand -hex 32 > .local/chess-coach-token
(cd engine && CHESS_COACH_TOKEN="$(cat ../.local/chess-coach-token)" uv run chess-coach serve)
(cd app && EXPO_PUBLIC_CHESS_COACH_TOKEN="$(cat ../.local/chess-coach-token)" CHESS_COACH_API_TARGET=http://127.0.0.1:8000 npx expo start --port 8081)
```

Then open http://localhost:8081.
The dev server answers the whole network and passes `/api` on to the backend, so the backend has to ask for the token, as it does when `start.ps1` starts it.
With `--tunnel`, start the backend with `CHESS_COACH_ALLOWED_HOSTS=.exp.direct` as well: it refuses what the dev server was asked for under a name it was not given.

## Open it on the iPhone

1. Connect the iPhone to the same Wi-Fi as this PC.
2. Open `logs\expo-go-qr.png` on the PC and scan it with the iPhone's Camera, then tap the Expo Go banner.
   Or open Expo Go, tap "Enter URL manually" and type the `exp://` link that `start.ps1` printed.
3. The first load builds the app, which takes about 30 seconds.
   After that Expo Go remembers the project under "Recently opened".

A saved change to the app's code reloads on the phone by itself.
Shake the phone to open Expo Go's menu if you need to reload by hand.

## Put a private copy online

This is optional, and nothing above needs it.
It is a second copy of ChessBrain on [Vercel](https://vercel.com), where you sign in with a code sent by email.
It is for you alone until you [open it to others](#open-it-to-others), who each get an account and see only what is theirs.
[Supabase](https://supabase.com) stores the data, and Resend sends the code.
Nothing needs setting in Supabase's dashboard.
Your own computer still fetches and analyses the games, and publishes the result.

What is different there:

- It cannot fetch or analyse games itself, so for your own games those buttons are gone, and new ones appear after you publish.
  For everybody else [the worker](docs/worker.md) does it, on your computer.
- It has the part of the puzzle library around your rating, not all 6.2 million puzzles.
  When it is open to others, the part is about as large and has puzzles for every level.
- It keeps its own puzzle sets, attempts, chats and lessons. They start empty and are not shared with the copy on your computer.
- The coach runs on a model from OpenRouter, which costs money for every message, up to a limit a day. See [engine/README.md](engine/README.md#the-coach-on-openrouter).
- The first request after a quiet time is slower, because the site has to start and fetch your data.

You need a Supabase project, a Vercel account with its command line tool signed in, an OpenRouter key and a free [Resend](https://resend.com) account.
Make the Resend account with the address you will sign in with: until you have it send from a domain of your own, it only sends to that one.
Use a Supabase project that holds nothing else.

On Windows, run these commands in Git Bash.
`deploy.sh` also needs Python under the name `python3`.

1. Put the settings in `.env` at the top of the repository, which is not committed:

   ```
   SUPABASE_URL=https://<your project>.supabase.co
   SUPABASE_SECRET_KEY=<a secret key from Project Settings, API Keys>
   SUPABASE_DB_HOST=<the host of the transaction pooler, from the project's Connect button>
   SUPABASE_DB_PASSWORD=<the database password>
   OPENROUTER_API_KEY=<your key>
   RESEND_API_KEY=<a key that may only send>
   ALLOWED_EMAIL=<your address, the same as your Resend account's>
   CHESS_COACH_VERCEL_SCOPE=<your Vercel team>
   CHESS_COACH_VERCEL_REGION=<the Vercel region nearest to the Supabase project, such as syd1>
   ```

2. Publish your games and part of the puzzle library to a private folder in Supabase:

   ```bash
   cd engine && uv run --env-file ../.env chess-coach publish
   ```

3. Make the Vercel project, then put the site on it:

   ```bash
   vercel project create chessbrain --scope <your Vercel team>
   ./scripts/deploy.sh --production --settings
   ```

   `--settings` sends the settings to Vercel as secrets, and is only needed the first time and when one changes.
   It sends your username and name as well, from `.local/player.json` or from `CHESS_COACH_USERNAME` and `CHESS_COACH_PLAYER_NAME`, and stops when one of the two is missing.
   It also sends `CHESS_COACH_DAILY_USD`, the most that the coach may cost in a day, and `CHESS_COACH_BUCKET` when they are set.
   Without them the site keeps what it was sent before, or 1 dollar and `chess-coach`: taking a line out of `.env` changes nothing there, so write the value that you want.
   A setting that this computer has as an environment variable goes before the one in `.env`, and the script says so.
   Run it as `env -u OPENROUTER_API_KEY ./scripts/deploy.sh --settings` to send the one in `.env`.
   Without `--production` you get a preview with an address of its own.
   A preview works on the same database and files as the live site, and takes the tables to its own version at the first visit.
   Vercel makes the very first deployment of a new project the live one, so it refuses a preview until there has been one with `--production`.

After new games are analysed on your computer, run `publish` again.
The site notices within a minute, with no new deployment.
`./scripts/deploy.sh --production` replaces the live site, and wants the settings sent for it once with `--settings`.
It refuses while something is not committed or the last commit is not on `origin`, because the site's notice links to the commit it was made from; a preview and `--dry-run` only say so.
[docs/operations.md](docs/operations.md) says how to release, how to go back to the version before, what to back up and where to look when something is wrong.

The site can also hold the games of a second player of yours, and "Who plays here" on the page "You" switches between the two.
See [engine/README.md](engine/README.md#more-than-one-player); then run `publish`, and deploy once with `--settings`.
Do the same after taking a player off the list: `--settings` sends the list as it is now, also when it is empty, and until then the site goes on showing them.

`./scripts/deploy.sh --dry-run` builds the site on your computer and sends nothing.
`./scripts/deploy.sh --stage <a new folder>` only lays out there the files that would be sent, without the web app, and builds and sends nothing.

### Open it to others

Until you say otherwise, only you can sign in, and anyone else is told that the site is not open.

1. Have Resend send from a domain of your own, or it only reaches you.
   A subdomain of one that you already have is enough, such as `chess.example.com`: the mail of `example.com` itself is not touched, and the site can stay at its `vercel.app` address.
   Add it at [resend.com/domains](https://resend.com/domains) and set the DNS records it shows, or let Resend set them when the DNS is at Cloudflare.
2. Add these to `.env`, and deploy with `--settings`:

   ```
   CHESS_COACH_SIGN_UP=open
   CHESS_COACH_MAIL_FROM="ChessBrain <code@<that domain>>"
   CHESS_COACH_MAIL_REPLY_TO=<an address that you read>
   ```

   The last one is where an answer to the email goes, and everyone who asks for a code can see it.
   The script does not open the site while one of the two is missing.
   `CHESS_COACH_CONTACT=<an email address or a web address>` may be added: it tells Chess.com and Lichess whom to write to, and no page of the site shows it.
3. Run `publish` again, so that the site has puzzles for every level and not only for yours.
4. Start [the worker](docs/worker.md): without it nobody but you gets any games.

Anyone with an email address can then make an account, with a player of their own.
Set `CHESS_COACH_SIGN_UP=owner` again to close it: everyone but you is out from the moment that version is live, and everything of theirs is kept.

These commands show who is there and what they use, and stop an account, let it back in, delete it or sign it out:

```bash
cd engine
CHESS_COACH_STATE=postgres uv run --env-file ../.env chess-coach accounts list
CHESS_COACH_STATE=postgres uv run --env-file ../.env chess-coach accounts stop alex@example.com
```

[engine/README.md](engine/README.md) has them all.
The limits on how much one person and everyone together can use are there too, under "The hosted copy".

## Refresh the data after more games

The servers can keep running while the data refreshes.

```powershell
cd engine
uv run chess-coach refresh --days 14
```

`refresh` downloads the new games, analyses the rapid ones with Stockfish unless `--time-class` names another kind, and rebuilds the mistakes, clusters, puzzles and cluster titles.
Analysis takes about a second per position per worker, so keep `--days` to the games you have not analysed yet.
The next request in the app sees the new data, so nothing needs a restart.
In the browser, "Look for new games" under "Add games" on the Games page does the same for the last week, and "Look at it now" does one game.
Puzzle sets and attempts are kept in a separate store, so a refresh never loses them.
[engine/README.md](engine/README.md) describes every step and its options.

## AI vs AI

Two sides play a whole game while you watch: Claude models on your own Claude login, or Stockfish at one of its steps.
It can be paused, a side can be taken over at any move, and the coach can be asked about it.
In the browser, the AI games page starts one, shows the one that is going on and keeps those that are over.
It uses your Claude plan and never an API key, and `CHESS_COACH_AI_GAMES=0` turns it off.
`uv run chess-coach ai-game` in `engine/` lets two Claude models play each other and keeps the game in `ai-games/`, one JSON file per game.
Opus 5.5 has White and Opus 5.6 has Black unless you say otherwise with `--white` and `--black`.
The players get the position, the moves so far and the list of legal moves, and no engine.
Stockfish labels the moves afterwards.
Each move is saved as it is played, so the same command carries on a game that was cut off; add `--day` if it began on another day.
It uses your Claude plan and stops if the machine is set up with an API key instead.
One game says nothing about which model plays better.

## Start your history again

Puzzle sets, attempts, conversations, lessons, practice games, what the coach remembers of you and the threads of the web app live in `engine\data\state.sqlite`.
To clear all of it, for example after testing, run:

```powershell
cd engine
uv run chess-coach reset-state
```

It lists what it will delete, asks you to type `yes`, and copies the file to `engine\data\backups\` first.
The analysed games, mistakes and puzzles stay as they are, and the servers can keep running.
The app on the phone then starts a new conversation by itself.
Each browser keeps its own copy of the web app's threads and sends it to the server again, so delete in the app the threads you no longer want.

## Troubleshooting

**The phone cannot open the app.**
Check that the phone and the PC are on the same Wi-Fi.
A guest network, the phone's mobile data or a VPN on either device keeps them apart.
Then read what `start.ps1` said about Windows Firewall.
If it printed a `New-NetFirewallRule` command, run that command once in PowerShell opened as administrator.
That rule covers private networks, so Windows must also treat the home Wi-Fi as private.
Set that in Settings, Network and internet, Wi-Fi, then the network's name.

**The phone and the PC cannot share a network.**
Use Expo's tunnel instead.
It needs an Expo access token, made at https://expo.dev/settings/access-tokens.

```powershell
.\scripts\stop.ps1
$env:EXPO_TOKEN = '<your token>'
.\scripts\start.ps1 -Tunnel
```

The tunnel link changes on every start.
Without a token or an `npx expo login`, `start.ps1 -Tunnel` stops and says so.

**The app says it can't reach the coach.**
The backend is not running or not ready.
Run `.\scripts\start.ps1`, which starts whatever is missing, and read `logs\backend.log` if it fails.
http://127.0.0.1:8000/api/health?counts=true on the PC shows the backend's state and data counts.
When it reports `"claude": "unavailable"`, the chat cannot answer.
Check that Claude Code is signed in on this PC, then restart with `stop.ps1` and `start.ps1`.

**The PC's address changed.**
This happens after joining another network.
`start.ps1` warns about it.
Run `stop.ps1` and `start.ps1` to advertise the new address, then open the new link on the phone.

**A port is in use.**
`start.ps1` names the program holding port 8000 or 8081.
Close it, or run `stop.ps1` if it is an old Chess Coach process.

**PowerShell refuses to run the script.**
If it says that running scripts is disabled, run `powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1`, which changes no setting.

## Security

In the browser setup the backend listens on `127.0.0.1` only, so nothing else on the network can reach it.
The phone setup is for a trusted home network and for testing.
The dev server and its `/api` proxy answer anyone on the same network as this PC, and in tunnel mode anyone who has the tunnel link while it runs.
The backend checks an access token on every request under `/api` except `/api/health`, but the token is built into the app bundle that the dev server hands out, so anyone who can load the app can read it.
It answers what came through the dev server only when that was asked for at `localhost`, at an IP address or at a name in `CHESS_COACH_ALLOWED_HOSTS`, so a website that points a name of its own at this PC gets nothing from it.
`start.ps1` gives it the names of Expo's tunnels, `.exp.direct`.
The coach runs on your own Claude Code login, for local testing by you only.

The private copy online refuses every request until the browser has signed in, with a code sent by email, except the sign-in itself and `/api/health`, which then says that the site is up, and nothing of a player or the data.
Who has the code from the email has the account, so an account is as safe as its mailbox.
The session is a cookie that scripts cannot read.
The database tables and the published files are closed to Supabase's public addresses, and no key reaches the browser.
Vercel's standard protection puts a second lock, a Vercel login, in front of previews, but it leaves the live site's main address open, so there the sign-in is the only one.
Everyone who signs in has an account of their own, and a request can only be about a player of that account.
Your own players belong to the account with the address in `ALLOWED_EMAIL`, and to no other.
For somebody else's player the answer is the same as for one who does not exist.
The coach there runs on OpenRouter, because your Claude login is for you alone.

## Checks

```powershell
cd engine
uv run ruff check
uv run ruff format --check
uv run pytest
cd ../app
npm run check
npx expo-doctor
```

## Licence

ChessBrain is free software under the GNU Affero General Public License, version 3 or later: see [LICENSE](LICENSE).
It includes and uses other people's work, listed in [NOTICE.md](NOTICE.md).
A running copy shows all of it at `/notices.txt`, the hosted one as well, without a sign-in.
It is not affiliated with Chess.com, Lichess, Anthropic or T3 Tools.
