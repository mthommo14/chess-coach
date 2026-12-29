# Third-party notices

ChessBrain, in the repository Chess Coach, is licensed under AGPL-3.0-or-later, see [LICENSE](LICENSE).
It includes or uses the work below.

| What | Licence | How it is used |
|---|---|---|
| [Lichess puzzle tagger](https://github.com/ornicar/lichess-puzzler) | AGPL-3.0 | Vendored unchanged in `third_party/lichess-puzzler-tagger/` and imported by the engine. |
| [Stockfish](https://stockfishchess.org), through the npm package [`stockfish`](https://github.com/nmrugg/stockfish.js) | GPL-3.0 | Run as a separate program: on the computer or server, where npm installs it or `scripts/deploy.sh` copies it with its licence, and in the browser, from `app/public/engine/` with its licence. |
| [python-chess](https://github.com/niklasf/python-chess) | GPL-3.0-or-later | A Python dependency. Not in this repository. |
| [chess.js](https://github.com/jhlywa/chess.js) | BSD-2-Clause | An npm dependency, in the script that a browser loads. Not in this repository. Full notice in [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| [React](https://github.com/facebook/react), [marked](https://github.com/markedjs/marked), and small parts of [Babel](https://github.com/babel/babel), [Expo](https://github.com/expo/expo) and [React Native](https://github.com/facebook/react-native) | MIT | npm dependencies, in the script that a browser loads. Not in this repository. Full notice in [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| [Lichess puzzle database](https://database.lichess.org/#puzzles) | CC0 | Downloaded when you import the library. Only the evals' small sample is in this repository. |
| [Lichess game database](https://database.lichess.org) | CC0 | Read once by `engine/experiments/triage.py` to measure the quick look. Not in this repository. |
| [Lichess chess-openings](https://github.com/lichess-org/chess-openings) | CC0 | Downloaded when it is needed. Not in this repository. |
| Nine chess books of 1786 to 1921, by Franklin, Penn, Edge, Steinitz, Bird, Mason (two), Lasker and Capablanca, from [Project Gutenberg](https://www.gutenberg.org), the [Internet Archive](https://archive.org) and [Wikisource](https://en.wikisource.org) | Public domain | Downloaded by `chess-coach shelf fetch`, and passages of them go on the shelf that the search reads. `engine/src/chess_coach/shelf/sources.json` names each book, where it comes from and why it is free. Not in this repository: `shelf/chosen.json` names each passage by its first and last words, and has the few words that were changed in it. |
| 25 articles of the English [Wikipedia](https://en.wikipedia.org), by its writers | CC BY-SA 4.0 | Downloaded in the same way, each in the version that `sources.json` names. Shortened passages go on the same shelf, each with the name of its page, that version and the licence. Not in this repository, but for those words in `chosen.json`. |
| Chess pieces by Colin M.L. Burnett | BSD (3-clause option) | In `app/assets/pieces/cburnett/`. The browser's Classic set and the little pieces in written moves are drawn from them. Full notice in [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| Chess pieces: Celtic, Fantasy and Spatial by Maurizio Monge | MIT | In `app/public/pieces/`, from Lichess's repository. Full notice in [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| Chess pieces: Chessnut by Alexis Luengas | Apache-2.0 | In `app/public/pieces/chessnut/`, from Lichess's repository, with the licence. |
| [T3 Code](https://github.com/pingdotgg/t3code) | MIT | The design of the chat and of the desktop's controls was adapted from it. Full notice in [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| [Commissioner](https://github.com/kosbarts/Commissioner) by the Commissioner Project Authors | SIL Open Font License 1.1 | The web app's typeface, in `app/public/fonts/` with its licence. |
| [Lucide](https://lucide.dev) by Lucide Contributors | ISC, and MIT for the parts from Feather | The web app's icons, copied into `app/src/features/desktop/icons.ts`. Full notice in [app/THIRD_PARTY_NOTICES.md](app/THIRD_PARTY_NOTICES.md). |
| [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk) | MIT | A Python dependency. Not in this repository. |
| [Interpretable Context Methodology](https://github.com/RinDig/Interpretable-Context-Methodology) by Jake Van Clief | MIT | The idea of layered context behind `engine/src/chess_coach/coach/playbook/`. The files themselves were written for this project. |
| The puzzle sample in `engine/evals/player/library.csv.zst` | CC0 | 6,000 puzzles from the Lichess puzzle database, for the evals. |
| Chess notes in `engine/src/chess_coach/knowledge/` | Same as ChessBrain | Written for this project from general chess knowledge. No book or course was copied. What they claim about a position was checked with Stockfish or Lichess's endgame tablebase. The moves of famous games are taken from the public page each note names. `facts.jsonl` beside them names the public page behind a statement, with the few words of it that say so. |
| The flat chess pieces, the move marks, and the ChessBrain sign | Same as ChessBrain | Drawn for this project. In `app/public/pieces/flat/`, and in `board/GradeMark.tsx` and `Brand.tsx` in `app/src/features/desktop/`. The favicon and the app's icons are drawn from the same sign. |
