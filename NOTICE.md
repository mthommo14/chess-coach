# Third-party notices

ChessBrain, in the repository Chess Coach, is licensed under AGPL-3.0-or-later, see [LICENSE](LICENSE).
It includes or uses the work below.

| What | Licence | How it is used |
|---|---|---|
| [Lichess puzzle tagger](https://github.com/ornicar/lichess-puzzler) | AGPL-3.0 | Vendored unchanged in `third_party/lichess-puzzler-tagger/` and imported by the engine. |
| [Stockfish](https://stockfishchess.org), through the npm package `stockfish` | GPL-3.0 | Installed by npm and run as a separate process. Not in this repository. `scripts/deploy.sh` copies it, with its licence, to the owner's private site. |
| [python-chess](https://github.com/niklasf/python-chess) | GPL-3.0-or-later | A Python dependency. Not in this repository. |
| [chess.js](https://github.com/jhlywa/chess.js) | BSD-2-Clause | An npm dependency. Not in this repository. |
| [Lichess puzzle database](https://database.lichess.org/#puzzles) | CC0 | Downloaded when you import the library. Only the evals' small sample is in this repository. |
| [Lichess game database](https://database.lichess.org) | CC0 | Read once by `engine/experiments/triage.py` to measure the quick look. Not in this repository. |
| [Lichess chess-openings](https://github.com/lichess-org/chess-openings) | CC0 | Downloaded when it is needed. Not in this repository. |
| Chess pieces by Colin M.L. Burnett | BSD (3-clause option) | In `app/assets/pieces/cburnett/`. Full notice in [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| [T3 Code](https://github.com/pingdotgg/t3code) | MIT | The design of the chat and of the desktop's controls was adapted from it. Full notice in [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| [Inter](https://github.com/rsms/inter) by the Inter Project Authors | SIL Open Font License 1.1 | The desktop web app's typeface, a Latin subset in `app/public/fonts/` with its licence. |
| [Kanit](https://github.com/cadsondemak/kanit) by the Kanit Project Authors | SIL Open Font License 1.1 | The letters of the ChessBrain wordmark, as outlines in `Brand.tsx`, and the desktop web app's page headlines, in a Latin subset of Kanit Medium in `app/public/fonts/` with its licence. |
| [Lucide](https://lucide.dev) by Lucide Contributors | ISC, and MIT for the parts from Feather | The desktop web app's icons, copied into `app/src/features/desktop/icons.ts`. Full notice in [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk) | MIT | A Python dependency. Not in this repository. |
| [Interpretable Context Methodology](https://github.com/RinDig/Interpretable-Context-Methodology) by Jake Van Clief | MIT | The idea of layered context behind `engine/src/chess_coach/coach/playbook/`. The files themselves were written for this project. |
| The puzzle sample in `engine/evals/player/library.csv.zst` | CC0 | 6,000 puzzles from the Lichess puzzle database, for the evals. |
| Chess notes in `engine/src/chess_coach/knowledge/` | Same as ChessBrain | Written for this project from general chess knowledge. No book or course was copied. Every position in them was checked with Stockfish. |
| The flat chess pieces, the move marks, and the ChessBrain mark | Same as ChessBrain | Drawn for this project. In `app/assets/pieces/flat/`, and in `GradeMark.tsx` and `Brand.tsx` in `app/src/features/desktop/`, with the mark in `app/public/favicon.svg` too. |
| The phone app's icons and splash image | Expo's project template | Placeholders in `app/assets/images/`, to be replaced. |
