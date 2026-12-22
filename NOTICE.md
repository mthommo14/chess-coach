# Third-party notices

Chess Coach is licensed under AGPL-3.0-or-later, see [LICENSE](LICENSE).
It includes or uses the work below.

| What | Licence | How it is used |
|---|---|---|
| [Lichess puzzle tagger](https://github.com/ornicar/lichess-puzzler) | AGPL-3.0 | Vendored unchanged in `third_party/lichess-puzzler-tagger/` and imported by the engine. |
| [Stockfish](https://stockfishchess.org), through the npm package `stockfish` | GPL-3.0 | Installed by npm and run as a separate process. Not in this repository. |
| [python-chess](https://github.com/niklasf/python-chess) | GPL-3.0-or-later | A Python dependency. Not in this repository. |
| [chess.js](https://github.com/jhlywa/chess.js) | BSD-2-Clause | An npm dependency. Not in this repository. |
| [Lichess puzzle database](https://database.lichess.org/#puzzles) | CC0 | Downloaded when you import the library. Not in this repository. |
| [Lichess game database](https://database.lichess.org) | CC0 | Read once by `engine/experiments/triage.py` to measure the quick look. Not in this repository. |
| [Lichess chess-openings](https://github.com/lichess-org/chess-openings) | CC0 | Downloaded when it is needed. Not in this repository. |
| Chess pieces by Colin M.L. Burnett | BSD (3-clause option) | In `app/assets/pieces/cburnett/`. Full notice in [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| [T3 Code](https://github.com/pingdotgg/t3code) | MIT | The chat's design was adapted from it. Full notice in [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| [Source Sans 3](https://github.com/adobe-fonts/source-sans) by Adobe | SIL Open Font License 1.1 | The desktop web app's text typeface, in `app/public/fonts/` with its licence. |
| [Source Serif 4](https://github.com/adobe-fonts/source-serif) by the Source Serif 4 Project Authors | SIL Open Font License 1.1 | The desktop web app's title typeface, in `app/public/fonts/` with its licence. |
| [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk) | MIT | A Python dependency. Not in this repository. |
| Chess notes in `engine/src/chess_coach/knowledge/` | Same as Chess Coach | Written for this project from general chess knowledge. No book or course was copied. Every position in them was checked with Stockfish. |
| The flat chess pieces, the move marks, the control icons and the C2-D2 mark and wordmark | Same as Chess Coach | Drawn for this project. In `app/assets/pieces/flat/`, `app/public/favicon.svg` and `GradeMark.tsx`, `ui.tsx` and `Brand.tsx` in `app/src/features/desktop/`. |
| The phone app's icons and splash image | Expo's project template | Placeholders in `app/assets/images/`, to be replaced. |
