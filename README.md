# Chess Coach

Chess Coach studies your Chess.com games and coaches you, in a browser or on your phone.
It is a working prototype: opening lessons exist in the backend but have no screen in the app yet.
The backend analyses every move with Stockfish, groups your mistakes into clusters, and turns them into puzzles checked by the engine.
It also holds the 6.2 million puzzles of the Lichess library.
You chat with a Claude coach that reads this data, shows positions on a board next to the chat, and builds puzzle sets you play there.
Stockfish decides every chess fact, and Claude picks, groups and explains.

Everything runs on your own computer.
The iPhone opens the app in Expo Go over the home Wi-Fi.

## What is where

| Path | What it holds |
|---|---|
| `engine/` | The Python backend: data pipeline, puzzles, HTTP API and the coach. See [engine/README.md](engine/README.md). |
| `app/` | The Expo app for the phone. See [app/README.md](app/README.md) and [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| `scripts/` | `start.ps1` and `stop.ps1`, which host both on a Windows PC. |
| `docs/api.md` | The contract between the backend and the app. |
| `third_party/` | The Lichess puzzle tagger, vendored unchanged. See [third_party/README.md](third_party/README.md). |
| `logs/` | Made by `start.ps1`. One log per service, the process ids and the QR code. Not committed. |
| `.local/` | Your player settings, and the access token `start.ps1` makes on its first run. Not committed. |

## First-time setup

This needs Node.js 24, Python 3.13 and uv.
The start and stop scripts are for Windows 11; on Linux or macOS start the two servers by hand, as shown below.

```powershell
cd engine
uv sync
npm ci
cd ..\app
npm ci
```

Then say who you are, in `.local/player.json` at the top of the repository:

```json
{"username": "your_chess_com_username", "name": "what the coach calls you"}
```

`name` is optional.
The environment variables `CHESS_COACH_USERNAME` and `CHESS_COACH_PLAYER_NAME` do the same and win over the file.

The analysed data lives in `engine\data\`, which is not committed.
If it is missing, build it once with `uv run chess-coach refresh` in `engine\`, as described under "Refresh the data" below.

The coach signs in with the Claude Code login on this PC, so Claude Code must be signed in.

## Start and stop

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

On Linux or macOS, run each server in its own terminal:

```bash
cd engine && uv run chess-coach serve
cd app && CHESS_COACH_API_TARGET=http://127.0.0.1:8000 npx expo start --port 8081
```

Then open http://localhost:8081.

## Open it on the iPhone

1. Connect the iPhone to the same Wi-Fi as this PC.
2. Open `logs\expo-go-qr.png` on the PC and scan it with the iPhone's Camera, then tap the Expo Go banner.
   Or open Expo Go, tap "Enter URL manually" and type the `exp://` link that `start.ps1` printed.
3. The first load builds the app, which takes about 30 seconds.
   After that Expo Go remembers the project under "Recently opened".

A saved change to the app's code reloads on the phone by itself.
Shake the phone to open Expo Go's menu if you need to reload by hand.

## Refresh the data after more games

The servers can keep running while the data refreshes.

```powershell
cd engine
uv run chess-coach refresh --days 14
```

`refresh` downloads the new games from Chess.com, analyses the new rapid games with Stockfish, and rebuilds the mistakes, clusters, puzzles and cluster titles.
Analysis takes about a second per position per worker, so keep `--days` to the games you have not analysed yet.
The next request in the app sees the new data, so nothing needs a restart.
Puzzle sets and attempts are kept in a separate store, so a refresh never loses them.
[engine/README.md](engine/README.md) describes every step and its options.

## Start your history again

Puzzle sets, attempts, chat sessions and board events live in `engine\data\state.sqlite`.
To clear them, for example after testing, run:

```powershell
cd engine
uv run chess-coach reset-state
```

It lists what it will delete, asks you to type `yes`, and copies the file to `engine\data\backups\` first.
The analysed games, mistakes and puzzles stay as they are, and the servers can keep running.
The app on the phone then starts a new conversation by itself.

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
http://127.0.0.1:8000/api/health on the PC shows the backend's state and data counts.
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

This setup is for a trusted home network and for testing.
The dev server and its `/api` proxy answer anyone on the same network as this PC, and in tunnel mode anyone who has the tunnel link while it runs.
The backend checks an access token on every request except `/api/health`, but the token is built into the app bundle that the dev server hands out, so anyone who can load the app can read it.
The coach runs on your own Claude Code login, for local testing by you only.
Before anyone else uses Chess Coach it needs a real host, its own sign-in, and a Console API key for the coach, as [engine/README.md](engine/README.md) describes.

## Checks

```powershell
cd engine
uv run ruff check
uv run ruff format --check
uv run pytest
cd ..\app
npm run check
npx expo-doctor
```

## Licence

Chess Coach is free software under the GNU Affero General Public License, version 3 or later: see [LICENSE](LICENSE).
It includes and uses other people's work, listed in [NOTICE.md](NOTICE.md).
It is not affiliated with Chess.com, Lichess, Anthropic or T3 Tools.
